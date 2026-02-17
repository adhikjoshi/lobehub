import { evaluate } from '@lobechat/eval-rubric';
import type {
  EvalBenchmarkRubric,
  EvalRunMetrics,
  EvalRunTopicResult,
  RubricType,
} from '@lobechat/types';
import { serve } from '@upstash/workflow/nextjs';
import debug from 'debug';

import {
  AgentEvalBenchmarkModel,
  AgentEvalDatasetModel,
  AgentEvalRunModel,
  AgentEvalRunTopicModel,
} from '@/database/models/agentEval';
import { MessageModel } from '@/database/models/message';
import { getServerDB } from '@/database/server';
import { type FinalizeRunPayload } from '@/server/workflows/agentEvalRun';

const log = debug('lobe-server:workflows:finalize-run');

/**
 * Finalize run workflow - evaluates agent outputs and updates run metrics
 *
 * 1. Get run details + benchmark rubrics
 * 2. Get all RunTopics for this run
 * 3. For each RunTopic:
 *    a. Get the last assistant message as actual output
 *    b. Evaluate output against test case using rubrics
 *    c. Write score/passed/evalResult to RunTopic
 * 4. Aggregate metrics across all RunTopics
 * 5. Update run status to 'completed'
 */
export const { POST } = serve<FinalizeRunPayload>(
  async (context) => {
    const { runId, userId } = context.requestPayload ?? {};

    log('Starting: runId=%s', runId);

    if (!runId || !userId) {
      return { error: 'Missing runId or userId', success: false };
    }

    const db = await getServerDB();

    // Step 1: Get run details
    const run = await context.run('agent-eval-run:get-run', async () => {
      const runModel = new AgentEvalRunModel(db, userId);
      return runModel.findById(runId);
    });

    if (!run) {
      return { error: 'Run not found', success: false };
    }

    // Step 2: Get benchmark rubrics + dataset evalMode via dataset → benchmark chain
    const evalContext = await context.run('agent-eval-run:get-eval-context', async () => {
      const datasetModel = new AgentEvalDatasetModel(db, userId);
      const dataset = await datasetModel.findById(run.datasetId);
      if (!dataset) return null;

      const benchmarkModel = new AgentEvalBenchmarkModel(db, userId);
      const benchmark = await benchmarkModel.findById(dataset.benchmarkId);
      if (!benchmark) return null;

      return {
        benchmark,
        datasetEvalConfig: dataset.evalConfig,
        datasetEvalMode: dataset.evalMode,
      };
    });

    if (!evalContext) {
      // No benchmark found — mark run as failed
      await context.run('agent-eval-run:mark-failed', async () => {
        const runModel = new AgentEvalRunModel(db, userId);
        return runModel.update(runId, { status: 'failed' });
      });
      return { error: 'Benchmark not found for dataset', success: false };
    }

    const { benchmark, datasetEvalMode, datasetEvalConfig } = evalContext;
    const benchmarkRubrics = benchmark.rubrics;
    const passThreshold = (run.config?.passThreshold as number) ?? 0.6;

    log(
      'Using benchmark: id=%s rubrics=%d datasetEvalMode=%s passThreshold=%d',
      benchmark.id,
      benchmarkRubrics.length,
      datasetEvalMode ?? 'none',
      passThreshold,
    );

    // Step 3: Get all RunTopics
    const runTopics = await context.run('agent-eval-run:get-run-topics', async () => {
      const runTopicModel = new AgentEvalRunTopicModel(db, userId);
      return runTopicModel.findByRunId(runId);
    });

    log('Total RunTopics: %d', runTopics.length);

    // Step 4: Evaluate each RunTopic
    const metrics = await context.run('agent-eval-run:evaluate-and-score', async () => {
      const messageModel = new MessageModel(db, userId);
      const runTopicModel = new AgentEvalRunTopicModel(db, userId);

      let passedCases = 0;
      let failedCases = 0;
      let totalScore = 0;
      let totalDuration = 0;
      let totalCost = 0;
      let totalTokens = 0;
      const rubricScoreAcc: Record<string, { sum: number; count: number }> = {};

      for (const runTopic of runTopics) {
        const existingResult = runTopic.evalResult;

        // Accumulate runtime metrics from on-trajectory-complete
        if (existingResult?.duration) totalDuration += existingResult.duration;
        if (existingResult?.cost) totalCost += existingResult.cost;
        if (existingResult?.totalTokens) totalTokens += existingResult.totalTokens;

        // Get messages for this topic
        const messages = await messageModel.query({ topicId: runTopic.topicId });

        // Find the last assistant message
        const assistantMessages = messages.filter((m: { role: string }) => m.role === 'assistant');
        const lastAssistantMsg = assistantMessages.at(-1);

        if (!lastAssistantMsg || !lastAssistantMsg.content) {
          // No assistant output — mark as failed
          failedCases++;
          await runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
            evalResult: { ...existingResult, error: 'No assistant output', rubricScores: [] },
            passed: false,
            score: 0,
          });
          continue;
        }

        const testCase = runTopic.testCase;
        if (!testCase) continue;

        // Resolve rubrics: TestCase evalMode > Dataset evalMode > Benchmark rubrics
        const evalMode = (testCase.evalMode ?? datasetEvalMode) as RubricType | null | undefined;
        const evalConfig = testCase.evalConfig ?? datasetEvalConfig;

        let effectiveRubrics: EvalBenchmarkRubric[];
        if (evalMode) {
          effectiveRubrics = [
            {
              config: (evalConfig ?? {}) as unknown as EvalBenchmarkRubric['config'],
              id: `eval-mode-${evalMode}`,
              name: evalMode,
              type: evalMode,
              weight: 1,
            },
          ];
        } else {
          effectiveRubrics = benchmarkRubrics;
        }

        // Run evaluation
        const result = evaluate(lastAssistantMsg.content, testCase.content, effectiveRubrics, {
          passThreshold,
        });

        const evalResult: EvalRunTopicResult = {
          ...existingResult,
          rubricScores: result.rubricResults.map((r) => ({
            reason: r.reason,
            rubricId: r.rubricId,
            score: r.score,
          })),
        };

        // Write results to RunTopic
        await runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
          evalResult,
          passed: result.passed,
          score: result.score,
        });

        // Accumulate metrics
        totalScore += result.score;
        if (result.passed) {
          passedCases++;
        } else {
          failedCases++;
        }

        // Accumulate per-rubric scores
        for (const rr of result.rubricResults) {
          if (!rubricScoreAcc[rr.rubricId]) {
            rubricScoreAcc[rr.rubricId] = { count: 0, sum: 0 };
          }
          rubricScoreAcc[rr.rubricId].sum += rr.score;
          rubricScoreAcc[rr.rubricId].count++;
        }
      }

      const totalCases = runTopics.length;
      const rubricScores: Record<string, number> = {};
      for (const [rubricId, acc] of Object.entries(rubricScoreAcc)) {
        rubricScores[rubricId] = acc.count > 0 ? acc.sum / acc.count : 0;
      }

      // Wall-clock duration: from when the run started (updatedAt = set to 'running') to now
      const wallClockDuration = run.updatedAt
        ? Date.now() - new Date(run.updatedAt).getTime()
        : undefined;

      return {
        averageScore: totalCases > 0 ? totalScore / totalCases : 0,
        duration: wallClockDuration || undefined,
        failedCases,
        passRate: totalCases > 0 ? passedCases / totalCases : 0,
        passedCases,
        rubricScores,
        totalCases,
        totalCost: totalCost || undefined,
        totalDuration: totalDuration || undefined,
        totalTokens: totalTokens || undefined,
      } satisfies EvalRunMetrics;
    });

    log('Metrics: %O', metrics);

    // Step 5: Update run status
    await context.run('agent-eval-run:update-run', async () => {
      const runModel = new AgentEvalRunModel(db, userId);
      return runModel.update(runId, {
        metrics,
        status: 'completed',
      });
    });

    console.info(
      `[finalize-run] Run ${runId} completed: score=${metrics.averageScore.toFixed(2)} pass=${metrics.passedCases}/${metrics.totalCases}`,
    );

    return {
      metrics,
      runId,
      success: true,
    };
  },
  {
    flowControl: {
      key: 'agent-eval-run.finalize-run',
      parallelism: 1,
      ratePerSecond: 1,
    },
  },
);
