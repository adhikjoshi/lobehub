import { type LobeChatDatabase } from '@lobechat/database';
import { evaluate } from '@lobechat/eval-rubric';
import type {
  EvalBenchmarkRubric,
  EvalRunAgentSnapshot,
  EvalRunConfig,
  EvalRunMetrics,
  EvalRunTopicResult,
  RubricType,
} from '@lobechat/types';

import {
  AgentEvalBenchmarkModel,
  AgentEvalDatasetModel,
  AgentEvalRunModel,
  AgentEvalRunTopicModel,
} from '@/database/models/agentEval';
import { MessageModel } from '@/database/models/message';
import { TopicModel } from '@/database/models/topic';
import { AgentService } from '@/server/services/agent';

export class AgentEvalRunService {
  private readonly db: LobeChatDatabase;
  private readonly userId: string;
  private readonly runModel: AgentEvalRunModel;
  private readonly benchmarkModel: AgentEvalBenchmarkModel;
  private readonly datasetModel: AgentEvalDatasetModel;
  private readonly runTopicModel: AgentEvalRunTopicModel;
  private readonly messageModel: MessageModel;
  private readonly topicModel: TopicModel;
  private readonly agentService: AgentService;

  constructor(db: LobeChatDatabase, userId: string) {
    this.db = db;
    this.userId = userId;
    this.runModel = new AgentEvalRunModel(db, userId);
    this.benchmarkModel = new AgentEvalBenchmarkModel(db, userId);
    this.datasetModel = new AgentEvalDatasetModel(db, userId);
    this.runTopicModel = new AgentEvalRunTopicModel(db, userId);
    this.messageModel = new MessageModel(db, userId);
    this.topicModel = new TopicModel(db, userId);
    this.agentService = new AgentService(db, userId);
  }

  async createRun(params: {
    config?: {
      concurrency?: number;
      maxSteps?: number;
      timeout?: number;
    };
    datasetId: string;
    name?: string;
    targetAgentId?: string;
  }) {
    const agentSnapshot = params.targetAgentId
      ? await this.snapshotAgentConfig(params.targetAgentId)
      : undefined;

    const config = { ...params.config, agentSnapshot };

    return this.runModel.create({ ...params, config });
  }

  async deleteRun(id: string) {
    // 1. Get associated topics before deletion (cascade will remove run_topics rows)
    const runTopics = await this.runTopicModel.findByRunId(id);
    const topicIds = runTopics.map((rt) => rt.topicId).filter(Boolean);

    // 2. Delete the run (cascades to run_topics)
    const result = await this.runModel.delete(id);

    // 3. Delete orphaned topics
    if (topicIds.length > 0) {
      await this.topicModel.batchDelete(topicIds);
    }

    return result;
  }

  async getRunDetails(id: string) {
    let run = await this.runModel.findById(id);
    if (!run) return null;

    // Check if a 'running' run has timed out
    if (run.status === 'running') {
      const timedOut = await this.checkAndHandleRunTimeout(run);
      if (timedOut) {
        run = (await this.runModel.findById(id))!;
      }
    }

    // Get dataset and run topics in parallel
    const [dataset, runTopics] = await Promise.all([
      this.datasetModel.findById(run.datasetId),
      this.runTopicModel.findByRunId(id),
    ]);

    // Get target agent display info via AgentService (fallback for runs without snapshot)
    let targetAgent:
      | { avatar?: string; id: string; model?: string; provider?: string; title?: string }
      | undefined;
    if (run.targetAgentId) {
      const agentConfig = await this.agentService.getAgentConfigById(run.targetAgentId);
      if (agentConfig) {
        targetAgent = {
          avatar: agentConfig.avatar,
          id: run.targetAgentId,
          model: agentConfig.model,
          provider: agentConfig.provider,
          title: agentConfig.title,
        };
      }
    }

    return {
      ...run,
      dataset,
      targetAgent,
      topics: runTopics.map((rt) => ({
        createdAt: rt.createdAt,
        evalResult: rt.evalResult,
        passed: rt.passed,
        score: rt.score,
        status: rt.status,
        testCase: rt.testCase,
        testCaseId: rt.testCaseId,
        topic: rt.topic,
      })),
    };
  }

  async getAgentDisplayInfo(agentId: string) {
    const agentConfig = await this.agentService.getAgentConfigById(agentId);
    if (!agentConfig) return undefined;
    return {
      avatar: agentConfig.avatar,
      id: agentId,
      model: agentConfig.model,
      provider: agentConfig.provider,
      title: agentConfig.title,
    };
  }

  async recordTrajectoryCompletion(params: {
    runId: string;
    status?: string;
    telemetry: {
      completionReason?: string;
      cost?: number;
      duration?: number;
      errorMessage?: string;
      llmCalls?: number;
      steps?: number;
      toolCalls?: number;
      totalTokens?: number;
    };
    testCaseId: string;
  }): Promise<{ allDone: boolean; completedCount: number }> {
    const { runId, testCaseId, telemetry, status } = params;

    // Write runtime telemetry to RunTopic
    const runTopic = await this.runTopicModel.findByRunAndTestCase(runId, testCaseId);
    if (runTopic) {
      // Build merged evalResult with telemetry data — use this as base for all subsequent writes
      const evalResultWithTelemetry: EvalRunTopicResult = {
        ...runTopic.evalResult,
        completionReason: telemetry.completionReason,
        cost: telemetry.cost,
        duration: telemetry.duration,
        llmCalls: telemetry.llmCalls,
        rubricScores: runTopic.evalResult?.rubricScores ?? [],
        steps: telemetry.steps,
        toolCalls: telemetry.toolCalls,
        totalTokens: telemetry.totalTokens,
      };

      await this.runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
        evalResult: evalResultWithTelemetry,
      });

      if (status === 'error') {
        // Short-circuit: execution error — skip evaluation, write error directly
        await this.runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
          evalResult: {
            ...evalResultWithTelemetry,
            error:
              telemetry.errorMessage ||
              `Execution error: ${telemetry.completionReason || 'unknown'}`,
          },
          passed: false,
          score: 0,
          status: 'error',
        });
      } else {
        // Per-case evaluation: immediately evaluate this case against rubrics
        try {
          await this.evaluateCase(runId, { ...runTopic, evalResult: evalResultWithTelemetry });
        } catch {
          // Evaluation failure should not block telemetry or progress tracking
        }
      }
    }

    // Get run to read totalCases
    const run = await this.runModel.findById(runId);
    if (!run) return { allDone: false, completedCount: 0 };

    const totalCases = run.metrics?.totalCases;
    if (!totalCases) return { allDone: false, completedCount: 0 };

    // Aggregate real-time metrics from all RunTopics
    const allTopics = await this.runTopicModel.findByRunId(runId);
    const completedCount = allTopics.filter(
      (t) => (t.evalResult && 'completionReason' in t.evalResult) || t.status === 'timeout',
    ).length;
    const passedCases = allTopics.filter((t) => t.status === 'passed').length;
    const failedCases = allTopics.filter((t) => t.status === 'failed').length;
    const errorCases = allTopics.filter((t) => t.status === 'error').length;
    const timeoutCases = allTopics.filter((t) => t.status === 'timeout').length;

    let totalDuration = 0;
    let totalCost = 0;
    let totalTokens = 0;
    for (const t of allTopics) {
      const r = t.evalResult as Record<string, unknown> | null;
      if (r && ('completionReason' in r || t.status === 'timeout')) {
        if (typeof r.duration === 'number') totalDuration += r.duration;
        if (typeof r.cost === 'number') totalCost += r.cost;
        if (typeof r.totalTokens === 'number') totalTokens += r.totalTokens;
      }
    }

    // Update run metrics with real-time counts
    await this.runModel.update(runId, {
      metrics: {
        ...(run.metrics as EvalRunMetrics),
        completedCases: completedCount,
        errorCases,
        failedCases,
        passedCases,
        timeoutCases,
        totalCost: totalCost || undefined,
        totalDuration: totalDuration || undefined,
        totalTokens: totalTokens || undefined,
      },
    });

    return { allDone: completedCount >= totalCases, completedCount };
  }

  async evaluateAndFinalizeRun(params: {
    run: { id: string; metrics?: EvalRunMetrics | null; startedAt?: Date | null };
    runTopics: Array<{
      evalResult?: EvalRunTopicResult | null;
      passed?: boolean | null;
      runId: string;
      score?: number | null;
      status?: string | null;
      topicId: string;
    }>;
  }): Promise<EvalRunMetrics> {
    const { run, runTopics } = params;

    let passedCases = 0;
    let failedCases = 0;
    let errorCases = 0;
    let timeoutCases = 0;
    let totalScore = 0;
    let totalDuration = 0;
    let totalCost = 0;
    let totalTokens = 0;
    const rubricScoreAcc: Record<string, { count: number; sum: number }> = {};

    for (const runTopic of runTopics) {
      const existingResult = runTopic.evalResult;

      // Accumulate runtime metrics from on-trajectory-complete (including timeout)
      if (existingResult?.duration) totalDuration += existingResult.duration;
      if (existingResult?.cost) totalCost += existingResult.cost;
      if (existingResult?.totalTokens) totalTokens += existingResult.totalTokens;

      // Count by status
      if (runTopic.status === 'passed') {
        passedCases++;
      } else if (runTopic.status === 'failed') {
        failedCases++;
      } else if (runTopic.status === 'error') {
        errorCases++;
      } else if (runTopic.status === 'timeout') {
        timeoutCases++;
      }

      // Only accumulate scores for evaluated (non-error, non-timeout) cases
      if (runTopic.status !== 'error' && runTopic.status !== 'timeout' && runTopic.score != null) {
        totalScore += runTopic.score;
      }

      // Accumulate per-rubric scores from existing evalResult (exclude error/timeout cases)
      if (
        runTopic.status !== 'error' &&
        runTopic.status !== 'timeout' &&
        existingResult?.rubricScores
      ) {
        for (const rs of existingResult.rubricScores) {
          if (!rubricScoreAcc[rs.rubricId]) {
            rubricScoreAcc[rs.rubricId] = { count: 0, sum: 0 };
          }
          rubricScoreAcc[rs.rubricId].sum += rs.score;
          rubricScoreAcc[rs.rubricId].count++;
        }
      }
    }

    const totalCases = runTopics.length;
    const evaluatedCases = passedCases + failedCases;
    const rubricScores: Record<string, number> = {};
    for (const [rubricId, acc] of Object.entries(rubricScoreAcc)) {
      rubricScores[rubricId] = acc.count > 0 ? acc.sum / acc.count : 0;
    }

    // Wall-clock duration: from startedAt (DB column, set when run enters 'running') to now
    const startedAt = run.startedAt ? new Date(run.startedAt).getTime() : undefined;
    const wallClockDuration = startedAt ? Date.now() - startedAt : undefined;

    return {
      averageScore: evaluatedCases > 0 ? totalScore / evaluatedCases : 0,
      completedCases: totalCases,
      duration: wallClockDuration || undefined,
      errorCases,
      failedCases,
      passRate: totalCases > 0 ? passedCases / totalCases : 0,
      passedCases,
      rubricScores,
      timeoutCases,
      totalCases,
      totalCost: totalCost || undefined,
      totalDuration: totalDuration || undefined,
      totalTokens: totalTokens || undefined,
    } satisfies EvalRunMetrics;
  }

  private async evaluateCase(
    runId: string,
    runTopic: {
      evalResult?: EvalRunTopicResult | null;
      runId: string;
      testCase?: { content?: any; evalConfig?: any; evalMode?: string | null } | null;
      topicId: string;
    },
  ) {
    // Resolve eval context: run → dataset → benchmark
    const run = await this.runModel.findById(runId);
    if (!run) return;

    const dataset = await this.datasetModel.findById(run.datasetId);
    if (!dataset) return;

    const benchmark = await this.benchmarkModel.findById(dataset.benchmarkId);
    if (!benchmark) return;

    const passThreshold = (run.config?.passThreshold as number) ?? 0.6;
    const benchmarkRubrics = benchmark.rubrics;

    // Get messages for this topic
    const messages = await this.messageModel.query({ topicId: runTopic.topicId });
    const assistantMessages = messages.filter((m: { role: string }) => m.role === 'assistant');
    const lastAssistantMsg = assistantMessages.at(-1);

    const existingResult = runTopic.evalResult;

    if (!lastAssistantMsg || !lastAssistantMsg.content) {
      await this.runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
        evalResult: { ...existingResult, error: 'No assistant output', rubricScores: [] },
        passed: false,
        score: 0,
        status: 'error',
      });
      return;
    }

    const testCase = runTopic.testCase;
    if (!testCase) return;

    // Resolve rubrics: TestCase evalMode > Dataset evalMode > Benchmark rubrics
    const evalMode = (testCase.evalMode ?? dataset.evalMode) as RubricType | null | undefined;
    const evalConfig = testCase.evalConfig ?? dataset.evalConfig;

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
      effectiveRubrics = benchmarkRubrics ?? [];
    }

    // Run evaluation
    const result = await evaluate(
      { actual: lastAssistantMsg.content, rubrics: effectiveRubrics, testCase: testCase.content },
      { passThreshold },
    );

    const evalResult: EvalRunTopicResult = {
      ...existingResult,
      rubricScores: result.rubricResults.map((r) => ({
        reason: r.reason,
        rubricId: r.rubricId,
        score: r.score,
      })),
    };

    // Write results to RunTopic
    await this.runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
      evalResult,
      passed: result.passed,
      score: result.score,
      status: result.passed ? 'passed' : 'failed',
    });
  }

  /**
   * Check each pending RunTopic individually against the per-case timeout.
   * If a topic's createdAt + timeout has elapsed, mark it as 'timeout' and write duration.
   * If all topics reach terminal state after this, finalize the run (aggregate metrics + mark completed).
   * Returns true if any state was changed.
   */
  async checkAndHandleRunTimeout(run: {
    config?: EvalRunConfig | null;
    id: string;
    metrics?: EvalRunMetrics | null;
    startedAt?: Date | null;
  }): Promise<boolean> {
    const perCaseTimeout = (run.config?.timeout as number) ?? 1_200_000; // 20 min default
    const now = Date.now();

    // Early exit: if run started less than timeout ago, no topic could have timed out
    if (run.startedAt && now - new Date(run.startedAt).getTime() < perCaseTimeout) {
      return false;
    }

    // Single SQL: mark pending topics where created_at + timeout < NOW() as 'timeout'
    const timedOutRows = await this.runTopicModel.batchMarkTimeout(run.id, perCaseTimeout);
    if (timedOutRows.length === 0) return false;

    // Write evalResult with duration for each timed-out topic
    for (const row of timedOutRows) {
      const duration = row.createdAt ? now - new Date(row.createdAt).getTime() : undefined;
      await this.runTopicModel.updateByRunAndTopic(row.runId, row.topicId, {
        evalResult: {
          ...(row.evalResult as EvalRunTopicResult),
          completionReason: 'timeout',
          duration,
          rubricScores: (row.evalResult as EvalRunTopicResult)?.rubricScores ?? [],
        },
        passed: false,
        score: 0,
      });
    }

    // Check if all topics are now in terminal state → finalize the run
    const allTopics = await this.runTopicModel.findByRunId(run.id);
    const pendingCount = allTopics.filter((t) => !t.status || t.status === 'pending').length;

    if (pendingCount === 0) {
      const metrics = await this.evaluateAndFinalizeRun({
        run: { id: run.id, metrics: run.metrics, startedAt: run.startedAt },
        runTopics: allTopics,
      });

      const nonSuccessCases = (metrics.errorCases || 0) + (metrics.timeoutCases || 0);
      const runStatus = nonSuccessCases >= metrics.totalCases ? 'failed' : 'completed';

      await this.runModel.update(run.id, { metrics, status: runStatus });
    }

    return true;
  }

  private async snapshotAgentConfig(agentId: string): Promise<EvalRunAgentSnapshot | undefined> {
    const agentConfig = await this.agentService.getAgentConfigById(agentId);
    if (!agentConfig) return undefined;

    return {
      avatar: agentConfig.avatar,
      chatConfig: agentConfig.chatConfig as unknown as Record<string, unknown>,
      description: null,
      fewShots: agentConfig.fewShots,
      model: agentConfig.model,
      params: agentConfig.params as Record<string, unknown>,
      plugins: agentConfig.plugins,
      provider: agentConfig.provider,
      systemRole: agentConfig.systemRole,
      title: agentConfig.title,
    };
  }
}
