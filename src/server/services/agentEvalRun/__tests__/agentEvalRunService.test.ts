import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { getTestDB } from '@/database/core/getTestDB';
import {
  AgentEvalBenchmarkModel,
  AgentEvalRunModel,
  AgentEvalRunTopicModel,
} from '@/database/models/agentEval';
import {
  agentEvalBenchmarks,
  agentEvalDatasets,
  agentEvalRuns,
  agentEvalRunTopics,
  agentEvalTestCases,
  messages,
  topics,
  users,
} from '@/database/schemas';
import { AgentEvalRunService } from '@/server/services/agentEvalRun';

const serverDB = await getTestDB();

const userId = 'eval-service-test-user';

beforeEach(async () => {
  await serverDB.delete(messages);
  await serverDB.delete(agentEvalRunTopics);
  await serverDB.delete(agentEvalRuns);
  await serverDB.delete(agentEvalTestCases);
  await serverDB.delete(agentEvalDatasets);
  await serverDB.delete(agentEvalBenchmarks);
  await serverDB.delete(topics);
  await serverDB.delete(users);

  await serverDB.insert(users).values({ id: userId });
});

/**
 * Helper: set up a full eval chain (benchmark → dataset → testCase → run → topic → runTopic → message)
 */
async function setupEvalChain(opts: {
  assistantOutput?: string | null;
  benchmarkRubrics?: any[];
  datasetEvalConfig?: any;
  datasetEvalMode?: string | null;
  expected?: string;
  passThreshold?: number;
  totalCases?: number;
}) {
  const benchmarkModel = new AgentEvalBenchmarkModel(serverDB, userId);
  const benchmark = await benchmarkModel.create({
    identifier: 'test-benchmark',
    isSystem: false,
    name: 'Test Benchmark',
    rubrics: opts.benchmarkRubrics ?? [],
  });

  const [dataset] = await serverDB
    .insert(agentEvalDatasets)
    .values({
      benchmarkId: benchmark.id,
      evalConfig: opts.datasetEvalConfig,
      evalMode: opts.datasetEvalMode as any,
      identifier: 'test-dataset',
      name: 'Test Dataset',
      userId,
    })
    .returning();

  const [testCase] = await serverDB
    .insert(agentEvalTestCases)
    .values({
      userId,
      content: { expected: opts.expected ?? '42', input: 'What is 6*7?' },
      datasetId: dataset.id,
      sortOrder: 1,
    })
    .returning();

  const runModel = new AgentEvalRunModel(serverDB, userId);
  const run = await runModel.create({ datasetId: dataset.id, name: 'Test Run' });

  // Set totalCases in metrics so progress tracking works
  if (opts.totalCases !== undefined) {
    await runModel.update(run.id, {
      config: opts.passThreshold !== undefined ? { passThreshold: opts.passThreshold } : undefined,
      metrics: {
        averageScore: 0,
        failedCases: 0,
        passRate: 0,
        passedCases: 0,
        totalCases: opts.totalCases,
      },
    });
  }

  const [topic] = await serverDB
    .insert(topics)
    .values({ mode: 'test', title: 'Eval Topic', trigger: 'eval', userId })
    .returning();

  const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
  await runTopicModel.batchCreate([{ runId: run.id, testCaseId: testCase.id, topicId: topic.id }]);

  // Create assistant message if specified
  if (opts.assistantOutput !== undefined && opts.assistantOutput !== null) {
    await serverDB.insert(messages).values({
      content: opts.assistantOutput,
      role: 'assistant',
      topicId: topic.id,
      userId,
    });
  }

  return { benchmark, dataset, run, testCase, topic };
}

/**
 * Helper: set up multiple test cases for a single run
 */
async function setupMultiCaseRun(
  cases: Array<{
    assistantOutput?: string | null;
    expected?: string;
  }>,
  opts?: {
    benchmarkRubrics?: any[];
    datasetEvalMode?: string | null;
  },
) {
  const benchmarkModel = new AgentEvalBenchmarkModel(serverDB, userId);
  const benchmark = await benchmarkModel.create({
    identifier: 'test-benchmark',
    isSystem: false,
    name: 'Test Benchmark',
    rubrics: opts?.benchmarkRubrics ?? [],
  });

  const [dataset] = await serverDB
    .insert(agentEvalDatasets)
    .values({
      benchmarkId: benchmark.id,
      evalMode: (opts?.datasetEvalMode ?? null) as any,
      identifier: 'test-dataset',
      name: 'Test Dataset',
      userId,
    })
    .returning();

  const runModel = new AgentEvalRunModel(serverDB, userId);
  const run = await runModel.create({ datasetId: dataset.id, name: 'Test Run' });
  await runModel.update(run.id, {
    metrics: {
      averageScore: 0,
      failedCases: 0,
      passRate: 0,
      passedCases: 0,
      totalCases: cases.length,
    },
  });

  const result: Array<{ testCase: any; topic: any }> = [];

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const [testCase] = await serverDB
      .insert(agentEvalTestCases)
      .values({
        userId,
        content: { expected: c.expected ?? '42', input: `Q${i}` },
        datasetId: dataset.id,
        sortOrder: i + 1,
      })
      .returning();

    const [topic] = await serverDB
      .insert(topics)
      .values({ mode: 'test', title: `Topic ${i}`, trigger: 'eval', userId })
      .returning();

    const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
    await runTopicModel.batchCreate([
      { runId: run.id, testCaseId: testCase.id, topicId: topic.id },
    ]);

    if (c.assistantOutput !== undefined && c.assistantOutput !== null) {
      await serverDB.insert(messages).values({
        content: c.assistantOutput,
        role: 'assistant',
        topicId: topic.id,
        userId,
      });
    }

    result.push({ testCase, topic });
  }

  return { benchmark, cases: result, dataset, run };
}

describe('AgentEvalRunService', () => {
  describe('recordTrajectoryCompletion', () => {
    it('should write telemetry and update real-time metrics', async () => {
      const { run, testCase } = await setupEvalChain({
        assistantOutput: 'The answer is 42.',
        datasetEvalMode: 'contains',
        expected: '42',
        totalCases: 1,
      });

      const service = new AgentEvalRunService(serverDB, userId);
      const result = await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: {
          completionReason: 'stop',
          cost: 0.05,
          duration: 3000,
          llmCalls: 3,
          steps: 2,
          toolCalls: 5,
          totalTokens: 150,
        },
        testCaseId: testCase.id,
      });

      expect(result.completedCount).toBe(1);
      expect(result.allDone).toBe(true);

      // Verify telemetry was written to RunTopic
      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const runTopic = await runTopicModel.findByRunAndTestCase(run.id, testCase.id);
      expect(runTopic?.evalResult).toMatchObject({
        completionReason: 'stop',
        cost: 0.05,
        duration: 3000,
        llmCalls: 3,
        steps: 2,
        toolCalls: 5,
        totalTokens: 150,
      });

      // Verify evaluation happened (contains "42")
      expect(runTopic?.status).toBe('passed');
      expect(runTopic?.score).toBe(1);

      // Verify run metrics updated in real-time
      const runModel = new AgentEvalRunModel(serverDB, userId);
      const updatedRun = await runModel.findById(run.id);
      expect(updatedRun?.metrics).toMatchObject({
        completedCases: 1,
        passedCases: 1,
        failedCases: 0,
        errorCases: 0,
        totalCost: 0.05,
        totalDuration: 3000,
        totalTokens: 150,
      });
    });

    it('should persist toolCalls and llmCalls in evalResult', async () => {
      const { run, testCase } = await setupEvalChain({
        assistantOutput: '42',
        datasetEvalMode: 'contains',
        expected: '42',
        totalCases: 1,
      });

      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: {
          completionReason: 'stop',
          duration: 1000,
          llmCalls: 7,
          steps: 10,
          toolCalls: 12,
        },
        testCaseId: testCase.id,
      });

      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const runTopic = await runTopicModel.findByRunAndTestCase(run.id, testCase.id);

      expect(runTopic?.evalResult?.steps).toBe(10);
      expect(runTopic?.evalResult?.toolCalls).toBe(12);
      expect(runTopic?.evalResult?.llmCalls).toBe(7);
    });

    it('should persist toolCalls and llmCalls even on error status', async () => {
      const { run, testCase } = await setupEvalChain({
        assistantOutput: null,
        totalCases: 1,
      });

      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        status: 'error',
        telemetry: {
          completionReason: 'error',
          duration: 500,
          llmCalls: 2,
          steps: 3,
          toolCalls: 4,
        },
        testCaseId: testCase.id,
      });

      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const runTopic = await runTopicModel.findByRunAndTestCase(run.id, testCase.id);

      expect(runTopic?.status).toBe('error');
      expect(runTopic?.evalResult?.steps).toBe(3);
      expect(runTopic?.evalResult?.toolCalls).toBe(4);
      expect(runTopic?.evalResult?.llmCalls).toBe(2);
    });

    it('should return allDone=true when all cases complete', async () => {
      const { run, cases } = await setupMultiCaseRun(
        [
          { assistantOutput: '42', expected: '42' },
          { assistantOutput: '42', expected: '42' },
        ],
        { datasetEvalMode: 'contains' },
      );

      const service = new AgentEvalRunService(serverDB, userId);

      const result1 = await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', duration: 100 },
        testCaseId: cases[0].testCase.id,
      });
      expect(result1.allDone).toBe(false);
      expect(result1.completedCount).toBe(1);

      const result2 = await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', duration: 200 },
        testCaseId: cases[1].testCase.id,
      });
      expect(result2.allDone).toBe(true);
      expect(result2.completedCount).toBe(2);
    });

    it('should handle missing RunTopic gracefully', async () => {
      const { run } = await setupEvalChain({ totalCases: 1 });

      const service = new AgentEvalRunService(serverDB, userId);
      const result = await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop' },
        testCaseId: 'non-existent-test-case-id',
      });

      // No RunTopic found for this testCaseId, so no telemetry written
      // but progress tracking still works
      expect(result.completedCount).toBe(0);
    });

    it('should short-circuit on error status and skip evaluation', async () => {
      const { run, testCase } = await setupEvalChain({
        assistantOutput: '42',
        datasetEvalMode: 'contains',
        expected: '42',
        totalCases: 1,
      });

      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        status: 'error',
        telemetry: { completionReason: 'insufficient_user_quota', duration: 500 },
        testCaseId: testCase.id,
      });

      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const runTopic = await runTopicModel.findByRunAndTestCase(run.id, testCase.id);

      expect(runTopic?.status).toBe('error');
      expect(runTopic?.passed).toBe(false);
      expect(runTopic?.score).toBe(0);
      expect(runTopic?.evalResult?.error).toBe('Execution error: insufficient_user_quota');

      // Run metrics should reflect error
      const runModel = new AgentEvalRunModel(serverDB, userId);
      const updatedRun = await runModel.findById(run.id);
      expect(updatedRun?.metrics).toMatchObject({
        completedCases: 1,
        errorCases: 1,
        passedCases: 0,
        failedCases: 0,
      });
    });

    it('should write status=error when no assistant output exists', async () => {
      const { run, testCase } = await setupEvalChain({
        assistantOutput: null, // no assistant message
        benchmarkRubrics: [{ config: {}, id: 'r1', name: 'contains', type: 'contains', weight: 1 }],
        expected: '42',
        totalCases: 1,
      });

      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', duration: 100 },
        testCaseId: testCase.id,
      });

      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const runTopic = await runTopicModel.findByRunAndTestCase(run.id, testCase.id);

      expect(runTopic?.status).toBe('error');
      expect(runTopic?.passed).toBe(false);
      expect(runTopic?.score).toBe(0);
      expect(runTopic?.evalResult?.error).toBe('No assistant output');
    });

    it('should write status=failed when evaluation does not pass', async () => {
      const { run, testCase } = await setupEvalChain({
        assistantOutput: 'completely wrong answer',
        datasetEvalMode: 'equals',
        expected: '42',
        totalCases: 1,
      });

      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', duration: 100 },
        testCaseId: testCase.id,
      });

      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const runTopic = await runTopicModel.findByRunAndTestCase(run.id, testCase.id);

      expect(runTopic?.status).toBe('failed');
      expect(runTopic?.passed).toBe(false);
      expect(runTopic?.score).toBe(0);
    });

    it('should accumulate real-time metrics across multiple cases', async () => {
      const { run, cases } = await setupMultiCaseRun(
        [
          { assistantOutput: '42', expected: '42' },
          { assistantOutput: 'wrong', expected: '42' },
          { assistantOutput: '42', expected: '42' },
        ],
        { datasetEvalMode: 'equals' },
      );

      const service = new AgentEvalRunService(serverDB, userId);

      // Complete case 1 (pass)
      await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', cost: 0.01, duration: 1000, totalTokens: 50 },
        testCaseId: cases[0].testCase.id,
      });

      // Complete case 2 (fail)
      await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', cost: 0.02, duration: 2000, totalTokens: 80 },
        testCaseId: cases[1].testCase.id,
      });

      // Complete case 3 with error
      await service.recordTrajectoryCompletion({
        runId: run.id,
        status: 'error',
        telemetry: { completionReason: 'rate_limit', cost: 0.005, duration: 500, totalTokens: 10 },
        testCaseId: cases[2].testCase.id,
      });

      const runModel = new AgentEvalRunModel(serverDB, userId);
      const updatedRun = await runModel.findById(run.id);

      expect(updatedRun?.metrics).toMatchObject({
        completedCases: 3,
        passedCases: 1,
        failedCases: 1,
        errorCases: 1,
        totalDuration: 3500,
        totalTokens: 140,
      });
      expect((updatedRun?.metrics as any).totalCost).toBeCloseTo(0.035);
    });
  });

  describe('evaluateAndFinalizeRun', () => {
    it('should aggregate already-evaluated RunTopics into correct metrics', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1', startedAt: new Date(Date.now() - 10_000) },
        runTopics: [
          {
            evalResult: {
              cost: 0.01,
              duration: 1000,
              rubricScores: [{ rubricId: 'r1', score: 1 }],
              totalTokens: 50,
            },
            passed: true,
            runId: 'run-1',
            score: 1,
            status: 'passed',
            topicId: 'topic-1',
          },
          {
            evalResult: {
              cost: 0.02,
              duration: 2000,
              rubricScores: [{ rubricId: 'r1', score: 0.5 }],
              totalTokens: 80,
            },
            passed: false,
            runId: 'run-1',
            score: 0.5,
            status: 'failed',
            topicId: 'topic-2',
          },
        ],
      });

      expect(metrics.totalCases).toBe(2);
      expect(metrics.passedCases).toBe(1);
      expect(metrics.failedCases).toBe(1);
      expect(metrics.errorCases).toBe(0);
      expect(metrics.passRate).toBe(0.5);
      expect(metrics.averageScore).toBe(0.75);
      expect(metrics.totalDuration).toBe(3000);
      expect(metrics.totalCost).toBeCloseTo(0.03);
      expect(metrics.totalTokens).toBe(130);
      expect(metrics.rubricScores).toEqual({ r1: 0.75 });
      expect(metrics.duration).toBeGreaterThanOrEqual(9000);
    });

    it('should count errorCases separately and exclude from averageScore', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [
          {
            evalResult: { rubricScores: [{ rubricId: 'r1', score: 1 }] },
            passed: true,
            runId: 'run-1',
            score: 1,
            status: 'passed',
            topicId: 't1',
          },
          {
            evalResult: { rubricScores: [{ rubricId: 'r1', score: 0.3 }] },
            passed: false,
            runId: 'run-1',
            score: 0.3,
            status: 'failed',
            topicId: 't2',
          },
          {
            evalResult: { error: 'Execution error: quota', rubricScores: [] },
            passed: false,
            runId: 'run-1',
            score: 0,
            status: 'error',
            topicId: 't3',
          },
          {
            evalResult: { error: 'Execution error: rate_limit', rubricScores: [] },
            passed: false,
            runId: 'run-1',
            score: 0,
            status: 'error',
            topicId: 't4',
          },
        ],
      });

      expect(metrics.totalCases).toBe(4);
      expect(metrics.passedCases).toBe(1);
      expect(metrics.failedCases).toBe(1);
      expect(metrics.errorCases).toBe(2);
      // passRate uses totalCases as denominator: 1/4
      expect(metrics.passRate).toBe(0.25);
      // averageScore excludes errors: (1 + 0.3) / 2
      expect(metrics.averageScore).toBeCloseTo(0.65);
    });

    it('should handle all error cases', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [
          {
            evalResult: { error: 'err', rubricScores: [] },
            passed: false,
            runId: 'r',
            score: 0,
            status: 'error',
            topicId: 't1',
          },
          {
            evalResult: { error: 'err', rubricScores: [] },
            passed: false,
            runId: 'r',
            score: 0,
            status: 'error',
            topicId: 't2',
          },
        ],
      });

      expect(metrics.passRate).toBe(0);
      expect(metrics.averageScore).toBe(0);
      expect(metrics.errorCases).toBe(2);
    });

    it('should handle empty runTopics', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [],
      });

      expect(metrics.totalCases).toBe(0);
      expect(metrics.passRate).toBe(0);
      expect(metrics.averageScore).toBe(0);
    });

    it('should handle RunTopics with null status (unevaluated)', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [
          {
            evalResult: { duration: 1000, rubricScores: [] },
            passed: null,
            runId: 'r',
            score: null,
            status: null,
            topicId: 't1',
          },
        ],
      });

      expect(metrics.totalCases).toBe(1);
      expect(metrics.passedCases).toBe(0);
      expect(metrics.failedCases).toBe(0);
      expect(metrics.errorCases).toBe(0);
    });
  });

  describe('evaluateAndFinalizeRun - timeout cases', () => {
    it('should count timeoutCases and exclude from averageScore', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [
          {
            evalResult: { duration: 1000, rubricScores: [{ rubricId: 'r1', score: 1 }] },
            passed: true,
            runId: 'run-1',
            score: 1,
            status: 'passed',
            topicId: 't1',
          },
          {
            evalResult: { completionReason: 'timeout', duration: 1_200_000, rubricScores: [] },
            passed: false,
            runId: 'run-1',
            score: 0,
            status: 'timeout',
            topicId: 't2',
          },
          {
            evalResult: { error: 'Execution error', rubricScores: [] },
            passed: false,
            runId: 'run-1',
            score: 0,
            status: 'error',
            topicId: 't3',
          },
        ],
      });

      expect(metrics.totalCases).toBe(3);
      expect(metrics.passedCases).toBe(1);
      expect(metrics.failedCases).toBe(0);
      expect(metrics.errorCases).toBe(1);
      expect(metrics.timeoutCases).toBe(1);
      // passRate uses totalCases as denominator: 1/3
      expect(metrics.passRate).toBeCloseTo(1 / 3);
      expect(metrics.averageScore).toBe(1);
      // timeout duration should be accumulated
      expect(metrics.totalDuration).toBe(1_201_000);
    });

    it('should handle all timeout cases', async () => {
      const service = new AgentEvalRunService(serverDB, userId);

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [
          {
            evalResult: { completionReason: 'timeout', duration: 1_200_000, rubricScores: [] },
            passed: false,
            runId: 'r',
            score: 0,
            status: 'timeout',
            topicId: 't1',
          },
          {
            evalResult: { completionReason: 'timeout', duration: 1_200_000, rubricScores: [] },
            passed: false,
            runId: 'r',
            score: 0,
            status: 'timeout',
            topicId: 't2',
          },
        ],
      });

      expect(metrics.passRate).toBe(0);
      expect(metrics.averageScore).toBe(0);
      expect(metrics.timeoutCases).toBe(2);
      expect(metrics.errorCases).toBe(0);
      expect(metrics.totalDuration).toBe(2_400_000);
    });
  });

  describe('checkAndHandleRunTimeout', () => {
    it('should write evalResult with duration and completionReason for timed-out topics', async () => {
      const { run, cases } = await setupMultiCaseRun([
        { assistantOutput: null },
        { assistantOutput: null },
      ]);

      // Set run as 'running' with startedAt 30 min ago
      const runModel = new AgentEvalRunModel(serverDB, userId);
      await runModel.update(run.id, { status: 'running' });
      await serverDB
        .update(agentEvalRuns)
        .set({ startedAt: sql`NOW() - interval '30 minutes'` })
        .where(eq(agentEvalRuns.id, run.id));

      // Backdate all RunTopics to 25 min ago
      await serverDB
        .update(agentEvalRunTopics)
        .set({ createdAt: sql`NOW() - interval '25 minutes'` })
        .where(eq(agentEvalRunTopics.runId, run.id));

      const updatedRun = await runModel.findById(run.id);
      const service = new AgentEvalRunService(serverDB, userId);
      const changed = await service.checkAndHandleRunTimeout({
        ...updatedRun!,
        config: { timeout: 1_200_000 }, // 20 min
      });

      expect(changed).toBe(true);

      // Verify evalResult written with duration
      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const allTopics = await runTopicModel.findByRunId(run.id);

      for (const t of allTopics) {
        expect(t.status).toBe('timeout');
        expect(t.passed).toBe(false);
        expect(t.score).toBe(0);
        expect(t.evalResult).toMatchObject({
          completionReason: 'timeout',
        });
        // Duration should be roughly 25 min (±5s tolerance)
        expect((t.evalResult as any).duration).toBeGreaterThan(1_400_000);
        expect((t.evalResult as any).duration).toBeLessThan(1_600_000);
      }
    });

    it('should finalize run when all topics reach terminal state after timeout', async () => {
      const { run, cases } = await setupMultiCaseRun(
        [{ assistantOutput: '42', expected: '42' }, { assistantOutput: null }],
        { datasetEvalMode: 'contains' },
      );

      const runModel = new AgentEvalRunModel(serverDB, userId);
      await runModel.update(run.id, { status: 'running' });
      await serverDB
        .update(agentEvalRuns)
        .set({ startedAt: sql`NOW() - interval '30 minutes'` })
        .where(eq(agentEvalRuns.id, run.id));

      // Complete case 1 normally via recordTrajectoryCompletion
      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', cost: 0.01, duration: 2000, totalTokens: 100 },
        testCaseId: cases[0].testCase.id,
      });

      // Backdate case 2's RunTopic to 25 min ago (so it will time out)
      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const case2RunTopic = await runTopicModel.findByRunAndTestCase(run.id, cases[1].testCase.id);
      await serverDB
        .update(agentEvalRunTopics)
        .set({ createdAt: sql`NOW() - interval '25 minutes'` })
        .where(eq(agentEvalRunTopics.topicId, case2RunTopic!.topicId));

      // Now trigger timeout check
      const freshRun = await runModel.findById(run.id);
      const changed = await service.checkAndHandleRunTimeout({
        ...freshRun!,
        config: { timeout: 1_200_000 },
      });

      expect(changed).toBe(true);

      // Run should be finalized (no pending topics left)
      const finalRun = await runModel.findById(run.id);
      expect(finalRun?.status).toBe('completed');
      expect(finalRun?.metrics).toMatchObject({
        totalCases: 2,
        passedCases: 1,
        timeoutCases: 1,
      });
      expect((finalRun?.metrics as any).totalCost).toBeCloseTo(0.01);
    });

    it('should not finalize if some topics are still pending', async () => {
      const { run, cases } = await setupMultiCaseRun([
        { assistantOutput: null },
        { assistantOutput: null },
      ]);

      const runModel = new AgentEvalRunModel(serverDB, userId);
      await runModel.update(run.id, { status: 'running' });
      await serverDB
        .update(agentEvalRuns)
        .set({ startedAt: sql`NOW() - interval '30 minutes'` })
        .where(eq(agentEvalRuns.id, run.id));

      // Backdate only case 1 (case 2 stays recent → still pending)
      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const case1RunTopic = await runTopicModel.findByRunAndTestCase(run.id, cases[0].testCase.id);
      await serverDB
        .update(agentEvalRunTopics)
        .set({ createdAt: sql`NOW() - interval '25 minutes'` })
        .where(eq(agentEvalRunTopics.topicId, case1RunTopic!.topicId));

      const freshRun = await runModel.findById(run.id);
      const service = new AgentEvalRunService(serverDB, userId);
      const changed = await service.checkAndHandleRunTimeout({
        ...freshRun!,
        config: { timeout: 1_200_000 },
      });

      expect(changed).toBe(true);

      // Run should still be 'running' — case 2 is still pending
      const afterRun = await runModel.findById(run.id);
      expect(afterRun?.status).toBe('running');
    });

    it('should mark run as failed when all cases are timeout', async () => {
      const { run } = await setupMultiCaseRun([
        { assistantOutput: null },
        { assistantOutput: null },
      ]);

      const runModel = new AgentEvalRunModel(serverDB, userId);
      await runModel.update(run.id, { status: 'running' });
      await serverDB
        .update(agentEvalRuns)
        .set({ startedAt: sql`NOW() - interval '30 minutes'` })
        .where(eq(agentEvalRuns.id, run.id));

      // Backdate all RunTopics
      await serverDB
        .update(agentEvalRunTopics)
        .set({ createdAt: sql`NOW() - interval '25 minutes'` })
        .where(eq(agentEvalRunTopics.runId, run.id));

      const freshRun = await runModel.findById(run.id);
      const service = new AgentEvalRunService(serverDB, userId);
      await service.checkAndHandleRunTimeout({
        ...freshRun!,
        config: { timeout: 1_200_000 },
      });

      const finalRun = await runModel.findById(run.id);
      expect(finalRun?.status).toBe('failed');
      expect(finalRun?.metrics).toMatchObject({
        totalCases: 2,
        timeoutCases: 2,
        passedCases: 0,
        failedCases: 0,
        errorCases: 0,
      });
    });

    it('should mark run as failed when all cases are error + timeout', async () => {
      const { run, cases } = await setupMultiCaseRun([
        { assistantOutput: null },
        { assistantOutput: null },
      ]);

      const runModel = new AgentEvalRunModel(serverDB, userId);
      await runModel.update(run.id, { status: 'running' });
      await serverDB
        .update(agentEvalRuns)
        .set({ startedAt: sql`NOW() - interval '30 minutes'` })
        .where(eq(agentEvalRuns.id, run.id));

      // Complete case 1 as error
      const service = new AgentEvalRunService(serverDB, userId);
      await service.recordTrajectoryCompletion({
        runId: run.id,
        status: 'error',
        telemetry: { completionReason: 'rate_limit', duration: 500, errorMessage: 'Rate limited' },
        testCaseId: cases[0].testCase.id,
      });

      // Backdate case 2 to trigger timeout
      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const case2RunTopic = await runTopicModel.findByRunAndTestCase(run.id, cases[1].testCase.id);
      await serverDB
        .update(agentEvalRunTopics)
        .set({ createdAt: sql`NOW() - interval '25 minutes'` })
        .where(eq(agentEvalRunTopics.topicId, case2RunTopic!.topicId));

      const freshRun = await runModel.findById(run.id);
      await service.checkAndHandleRunTimeout({
        ...freshRun!,
        config: { timeout: 1_200_000 },
      });

      const finalRun = await runModel.findById(run.id);
      expect(finalRun?.status).toBe('failed');
      expect(finalRun?.metrics).toMatchObject({
        totalCases: 2,
        errorCases: 1,
        timeoutCases: 1,
        passedCases: 0,
      });
    });

    it('should return false and skip when run started less than timeout ago', async () => {
      const service = new AgentEvalRunService(serverDB, userId);
      const changed = await service.checkAndHandleRunTimeout({
        config: { timeout: 1_200_000 },
        id: 'any-run-id',
        startedAt: new Date(), // just now
      });

      expect(changed).toBe(false);
    });
  });

  describe('recordTrajectoryCompletion - timeout counting', () => {
    it('should count timeout topics in completedCount', async () => {
      const { run, cases } = await setupMultiCaseRun(
        [{ assistantOutput: '42', expected: '42' }, { assistantOutput: null }],
        { datasetEvalMode: 'contains' },
      );

      const runModel = new AgentEvalRunModel(serverDB, userId);
      await runModel.update(run.id, { status: 'running' });
      await serverDB
        .update(agentEvalRuns)
        .set({ startedAt: sql`NOW() - interval '30 minutes'` })
        .where(eq(agentEvalRuns.id, run.id));

      // Manually mark case 2 as timeout with evalResult (simulating what checkAndHandleRunTimeout does)
      const runTopicModel = new AgentEvalRunTopicModel(serverDB, userId);
      const case2RT = await runTopicModel.findByRunAndTestCase(run.id, cases[1].testCase.id);
      await runTopicModel.updateByRunAndTopic(case2RT!.runId, case2RT!.topicId, {
        evalResult: { completionReason: 'timeout', duration: 1_200_000, rubricScores: [] },
        passed: false,
        score: 0,
        status: 'timeout',
      });

      // Now complete case 1 normally
      const service = new AgentEvalRunService(serverDB, userId);
      const result = await service.recordTrajectoryCompletion({
        runId: run.id,
        telemetry: { completionReason: 'stop', cost: 0.01, duration: 2000, totalTokens: 100 },
        testCaseId: cases[0].testCase.id,
      });

      expect(result.completedCount).toBe(2); // 1 normal + 1 timeout
      expect(result.allDone).toBe(true);

      // Verify metrics include timeoutCases
      const updatedRun = await runModel.findById(run.id);
      expect(updatedRun?.metrics).toMatchObject({
        completedCases: 2,
        passedCases: 1,
        timeoutCases: 1,
      });
    });
  });

  describe('deleteRun', () => {
    it('should delete run and associated topics', async () => {
      const { run, topic } = await setupEvalChain({ totalCases: 1 });

      const service = new AgentEvalRunService(serverDB, userId);
      await service.deleteRun(run.id);

      const runModel = new AgentEvalRunModel(serverDB, userId);
      const deletedRun = await runModel.findById(run.id);
      expect(deletedRun).toBeUndefined();
    });
  });
});
