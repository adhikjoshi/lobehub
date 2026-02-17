import debug from 'debug';
import { NextResponse } from 'next/server';

import { AgentEvalRunModel, AgentEvalRunTopicModel } from '@/database/models/agentEval';
import { getServerDB } from '@/database/server';
import {
  AgentEvalRunWorkflow,
  type OnTrajectoryCompletePayload,
} from '@/server/workflows/agentEvalRun';

const log = debug('lobe-server:workflows:on-trajectory-complete');

/**
 * On-trajectory-complete webhook handler
 *
 * Receives a POST from the AgentRuntimeService completion webhook after an
 * agent operation finishes (success or error). Checks whether all test cases
 * for the run are done and, if so, triggers the finalize-run workflow.
 *
 * This is a plain Next.js route handler (NOT an Upstash workflow / serve()).
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as OnTrajectoryCompletePayload;
    const {
      runId,
      testCaseId,
      userId,
      operationId,
      reason,
      status,
      cost,
      duration,
      steps,
      totalTokens,
    } = body;

    if (!runId || !testCaseId || !userId) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    log(
      'Received: runId=%s testCaseId=%s operationId=%s reason=%s status=%s cost=%s duration=%s steps=%s totalTokens=%s',
      runId,
      testCaseId,
      operationId,
      reason,
      status,
      cost,
      duration,
      steps,
      totalTokens,
    );

    const db = await getServerDB();
    const runTopicModel = new AgentEvalRunTopicModel(db, userId);

    // Write runtime data to RunTopic
    const runTopic = await runTopicModel.findByRunAndTestCase(runId, testCaseId);
    if (runTopic) {
      await runTopicModel.updateByRunAndTopic(runTopic.runId, runTopic.topicId, {
        evalResult: {
          ...runTopic.evalResult,
          completionReason: reason,
          cost,
          duration,
          rubricScores: runTopic.evalResult?.rubricScores ?? [],
          steps,
          totalTokens,
        },
      });
      log('Updated RunTopic runtime data: runId=%s testCaseId=%s', runId, testCaseId);
    }

    // Get run to read totalCases
    const runModel = new AgentEvalRunModel(db, userId);
    const run = await runModel.findById(runId);
    if (!run) {
      return NextResponse.json({ error: 'Run not found' }, { status: 404 });
    }

    const totalCases = run.metrics?.totalCases;
    if (!totalCases) {
      return NextResponse.json({ message: 'No totalCases metric, skipping completion check' });
    }

    // Count RunTopics that have actually completed (have completionReason from webhook)
    const allTopics = await runTopicModel.findByRunId(runId);
    const completedCount = allTopics.filter(
      (t) => t.evalResult && 'completionReason' in t.evalResult,
    ).length;

    log(
      'Completion check: %d/%d (total RunTopics: %d)',
      completedCount,
      totalCases,
      allTopics.length,
    );

    // Update run metrics with completedCases for real-time progress tracking
    await runModel.update(runId, {
      metrics: {
        ...run.metrics,
        completedCases: completedCount,
      },
    });

    if (completedCount >= totalCases) {
      console.info(
        '[on-trajectory-complete] All %d test cases done for run %s, triggering finalize',
        totalCases,
        runId,
      );
      await AgentEvalRunWorkflow.triggerFinalizeRun({ runId, userId });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[on-trajectory-complete] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal error' },
      { status: 500 },
    );
  }
}
