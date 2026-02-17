import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentEvalRunService } from '../index';

// Hoisted mock functions
const {
  mockBenchmarkFindById,
  mockDatasetFindById,
  mockFindByRunAndTestCase,
  mockFindByRunId,
  mockMessageQuery,
  mockRunFindById,
  mockRunTopicUpdateByRunAndTopic,
  mockRunUpdate,
} = vi.hoisted(() => ({
  mockBenchmarkFindById: vi.fn(),
  mockDatasetFindById: vi.fn(),
  mockFindByRunAndTestCase: vi.fn(),
  mockFindByRunId: vi.fn(),
  mockMessageQuery: vi.fn(),
  mockRunFindById: vi.fn(),
  mockRunTopicUpdateByRunAndTopic: vi.fn(),
  mockRunUpdate: vi.fn(),
}));

vi.mock('@/database/models/agentEval', () => ({
  AgentEvalBenchmarkModel: vi.fn().mockImplementation(() => ({
    findById: mockBenchmarkFindById,
  })),
  AgentEvalDatasetModel: vi.fn().mockImplementation(() => ({
    findById: mockDatasetFindById,
  })),
  AgentEvalRunModel: vi.fn().mockImplementation(() => ({
    create: vi.fn(),
    findById: mockRunFindById,
    update: mockRunUpdate,
  })),
  AgentEvalRunTopicModel: vi.fn().mockImplementation(() => ({
    findByRunAndTestCase: mockFindByRunAndTestCase,
    findByRunId: mockFindByRunId,
    updateByRunAndTopic: mockRunTopicUpdateByRunAndTopic,
  })),
}));

vi.mock('@/database/models/message', () => ({
  MessageModel: vi.fn().mockImplementation(() => ({
    query: mockMessageQuery,
  })),
}));

vi.mock('@/server/services/agent', () => ({
  AgentService: vi.fn().mockImplementation(() => ({
    getAgentConfigById: vi.fn(),
  })),
}));

const mockDb = {} as any;
const userId = 'test-user';

describe('AgentEvalRunService', () => {
  let service: AgentEvalRunService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AgentEvalRunService(mockDb, userId);
  });

  describe('recordTrajectoryCompletion', () => {
    it('should write telemetry to RunTopic and update progress', async () => {
      mockFindByRunAndTestCase.mockResolvedValue({
        evalResult: { rubricScores: [] },
        runId: 'run-1',
        topicId: 'topic-1',
      });

      // Mock eval context chain to skip evaluation (no dataset found)
      mockRunFindById
        .mockResolvedValueOnce({ datasetId: 'ds-1', id: 'run-1' }) // for evaluateCase
        .mockResolvedValueOnce({ id: 'run-1', metrics: { totalCases: 3 } }); // for progress
      mockDatasetFindById.mockResolvedValue(null);

      mockFindByRunId.mockResolvedValue([
        { evalResult: { completionReason: 'done' } },
        { evalResult: { completionReason: 'done' } },
        { evalResult: {} },
      ]);

      const result = await service.recordTrajectoryCompletion({
        runId: 'run-1',
        telemetry: {
          completionReason: 'done',
          cost: 0.01,
          duration: 5000,
          steps: 3,
          totalTokens: 100,
        },
        testCaseId: 'tc-1',
      });

      expect(mockRunTopicUpdateByRunAndTopic).toHaveBeenCalledWith('run-1', 'topic-1', {
        evalResult: expect.objectContaining({
          completionReason: 'done',
          cost: 0.01,
          duration: 5000,
          steps: 3,
          totalTokens: 100,
        }),
      });

      expect(mockRunUpdate).toHaveBeenCalledWith('run-1', {
        metrics: { completedCases: 2, totalCases: 3 },
      });

      expect(result).toEqual({ allDone: false, completedCount: 2 });
    });

    it('should return allDone=true when all cases complete', async () => {
      mockFindByRunAndTestCase.mockResolvedValue({
        evalResult: { rubricScores: [] },
        runId: 'run-1',
        topicId: 'topic-1',
      });

      mockRunFindById
        .mockResolvedValueOnce({ datasetId: 'ds-1', id: 'run-1' })
        .mockResolvedValueOnce({ id: 'run-1', metrics: { totalCases: 2 } });
      mockDatasetFindById.mockResolvedValue(null);

      mockFindByRunId.mockResolvedValue([
        { evalResult: { completionReason: 'done' } },
        { evalResult: { completionReason: 'done' } },
      ]);

      const result = await service.recordTrajectoryCompletion({
        runId: 'run-1',
        telemetry: { completionReason: 'done' },
        testCaseId: 'tc-2',
      });

      expect(result).toEqual({ allDone: true, completedCount: 2 });
    });

    it('should handle missing RunTopic gracefully', async () => {
      mockFindByRunAndTestCase.mockResolvedValue(null);

      mockRunFindById.mockResolvedValue({
        id: 'run-1',
        metrics: { totalCases: 3 },
      });

      mockFindByRunId.mockResolvedValue([
        { evalResult: { completionReason: 'done' } },
        { evalResult: {} },
        { evalResult: {} },
      ]);

      const result = await service.recordTrajectoryCompletion({
        runId: 'run-1',
        telemetry: { completionReason: 'done' },
        testCaseId: 'tc-missing',
      });

      expect(mockRunTopicUpdateByRunAndTopic).not.toHaveBeenCalled();
      expect(result).toEqual({ allDone: false, completedCount: 1 });
    });

    it('should evaluate case and write passed/score after telemetry', async () => {
      mockFindByRunAndTestCase.mockResolvedValue({
        evalResult: { rubricScores: [] },
        runId: 'run-1',
        testCase: { content: { expectedOutput: 'hello' } },
        topicId: 'topic-1',
      });

      // evaluateCase: run → dataset → benchmark chain
      mockRunFindById
        .mockResolvedValueOnce({
          config: {},
          datasetId: 'ds-1',
          id: 'run-1',
        })
        .mockResolvedValueOnce({ id: 'run-1', metrics: { totalCases: 2 } });

      mockDatasetFindById.mockResolvedValue({
        benchmarkId: 'bench-1',
        id: 'ds-1',
      });

      mockBenchmarkFindById.mockResolvedValue({
        id: 'bench-1',
        rubrics: [
          {
            config: { expected: 'hello' },
            id: 'rubric-1',
            name: 'contains',
            type: 'contains',
            weight: 1,
          },
        ],
      });

      mockMessageQuery.mockResolvedValue([{ content: 'hello world', role: 'assistant' }]);

      mockFindByRunId.mockResolvedValue([
        { evalResult: { completionReason: 'done' } },
        { evalResult: { completionReason: 'done' } },
      ]);

      await service.recordTrajectoryCompletion({
        runId: 'run-1',
        telemetry: { completionReason: 'done', cost: 0.01, duration: 5000, totalTokens: 50 },
        testCaseId: 'tc-1',
      });

      // First call is telemetry write, second is evaluation write
      expect(mockRunTopicUpdateByRunAndTopic).toHaveBeenCalledTimes(2);

      // The second call should contain passed/score from evaluation
      const evalCall = mockRunTopicUpdateByRunAndTopic.mock.calls[1];
      expect(evalCall[0]).toBe('run-1');
      expect(evalCall[1]).toBe('topic-1');
      expect(evalCall[2]).toHaveProperty('passed');
      expect(evalCall[2]).toHaveProperty('score');
      expect(evalCall[2]).toHaveProperty('evalResult');
      expect(evalCall[2].evalResult.rubricScores).toBeDefined();
      expect(evalCall[2].evalResult.rubricScores.length).toBeGreaterThan(0);
    });

    it('should handle missing eval context gracefully', async () => {
      mockFindByRunAndTestCase.mockResolvedValue({
        evalResult: { rubricScores: [] },
        runId: 'run-1',
        topicId: 'topic-1',
      });

      // evaluateCase: run found but dataset not found
      mockRunFindById
        .mockResolvedValueOnce({ datasetId: 'ds-missing', id: 'run-1' })
        .mockResolvedValueOnce({ id: 'run-1', metrics: { totalCases: 2 } });
      mockDatasetFindById.mockResolvedValue(null);

      mockFindByRunId.mockResolvedValue([
        { evalResult: { completionReason: 'done' } },
        { evalResult: { completionReason: 'done' } },
      ]);

      const result = await service.recordTrajectoryCompletion({
        runId: 'run-1',
        telemetry: { completionReason: 'done' },
        testCaseId: 'tc-1',
      });

      // Telemetry write happens, but no evaluation write (no passed/score)
      expect(mockRunTopicUpdateByRunAndTopic).toHaveBeenCalledTimes(1);
      expect(mockRunTopicUpdateByRunAndTopic).toHaveBeenCalledWith('run-1', 'topic-1', {
        evalResult: expect.objectContaining({ completionReason: 'done' }),
      });

      // Progress tracking still works
      expect(result).toEqual({ allDone: true, completedCount: 2 });
    });
  });

  describe('evaluateAndFinalizeRun', () => {
    it('should aggregate already-evaluated RunTopics into correct metrics', async () => {
      const runTopics = [
        {
          evalResult: {
            cost: 0.01,
            duration: 1000,
            rubricScores: [{ rubricId: 'rubric-1', score: 1 }],
            totalTokens: 50,
          },
          passed: true,
          runId: 'run-1',
          score: 1,
          topicId: 'topic-1',
        },
        {
          evalResult: {
            cost: 0.02,
            duration: 2000,
            rubricScores: [{ rubricId: 'rubric-1', score: 0.5 }],
            totalTokens: 80,
          },
          passed: false,
          runId: 'run-1',
          score: 0.5,
          topicId: 'topic-2',
        },
      ];

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1', updatedAt: new Date(Date.now() - 10_000).toISOString() },
        runTopics,
      });

      expect(metrics.totalCases).toBe(2);
      expect(metrics.completedCases).toBe(2);
      expect(metrics.passedCases).toBe(1);
      expect(metrics.failedCases).toBe(1);
      expect(metrics.passRate).toBe(0.5);
      expect(metrics.averageScore).toBe(0.75);
      expect(metrics.totalDuration).toBe(3000);
      expect(metrics.totalCost).toBeCloseTo(0.03);
      expect(metrics.totalTokens).toBe(130);
      expect(metrics.rubricScores).toEqual({ 'rubric-1': 0.75 });
    });

    it('should handle RunTopics with null passed/score (unevaluated)', async () => {
      const runTopics = [
        {
          evalResult: { cost: 0.01, duration: 1000, rubricScores: [], totalTokens: 50 },
          passed: null,
          runId: 'run-1',
          score: null,
          topicId: 'topic-1',
        },
      ];

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics,
      });

      expect(metrics.totalCases).toBe(1);
      expect(metrics.passedCases).toBe(0);
      expect(metrics.failedCases).toBe(0);
      expect(metrics.averageScore).toBe(0);
    });

    it('should compute wall-clock duration from run.updatedAt', async () => {
      const fiveSecondsAgo = new Date(Date.now() - 5000).toISOString();

      const runTopics = [
        {
          evalResult: { rubricScores: [] },
          passed: true,
          runId: 'run-1',
          score: 1,
          topicId: 'topic-1',
        },
      ];

      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1', updatedAt: fiveSecondsAgo },
        runTopics,
      });

      expect(metrics.duration).toBeDefined();
      expect(metrics.duration).toBeGreaterThanOrEqual(4500);
      expect(metrics.duration).toBeLessThanOrEqual(10_000);
    });

    it('should handle empty runTopics', async () => {
      const metrics = await service.evaluateAndFinalizeRun({
        run: { id: 'run-1' },
        runTopics: [],
      });

      expect(metrics.totalCases).toBe(0);
      expect(metrics.passedCases).toBe(0);
      expect(metrics.failedCases).toBe(0);
      expect(metrics.averageScore).toBe(0);
      expect(metrics.passRate).toBe(0);
    });
  });
});
