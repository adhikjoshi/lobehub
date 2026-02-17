'use client';

import { Flexbox } from '@lobehub/ui';
import { memo, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { runSelectors, useEvalStore } from '@/store/eval';

import CaseHeader from './features/CaseBanner';
import ChatArea from './features/ChatArea';
import InfoSidebar from './features/InfoSidebar';

const CaseDetail = memo(() => {
  const { benchmarkId, runId, caseId } = useParams<{
    benchmarkId: string;
    caseId: string;
    runId: string;
  }>();
  const navigate = useNavigate();
  const runDetail = useEvalStore(runSelectors.getRunDetailById(runId!));
  const runResults = useEvalStore(runSelectors.getRunResultsById(runId!));
  const [caseResult, setCaseResult] = useState<any>(null);

  useEffect(() => {
    if (runResults?.results) {
      const found = runResults.results.find((r) => r.testCaseId === caseId);
      setCaseResult(found);
    }
  }, [runResults, caseId]);

  if (!caseResult) return null;

  const topicId = caseResult.topicId;
  const agentId = caseResult.topic?.agentId;

  return (
    <Flexbox height="100%" style={{ overflow: 'hidden' }}>
      <CaseHeader
        caseNumber={(caseResult.testCase?.sortOrder ?? 0) + 1}
        evalResult={caseResult.evalResult}
        passed={caseResult.passed}
        runName={runDetail?.name || runId!.slice(0, 8)}
        onBack={() => navigate(`/eval/bench/${benchmarkId}/runs/${runId}`)}
      />
      <Flexbox horizontal flex={1} style={{ overflow: 'hidden' }}>
        {topicId && agentId ? (
          <ChatArea agentId={agentId} topicId={topicId} />
        ) : (
          <Flexbox flex={1} />
        )}
        <InfoSidebar
          evalResult={caseResult.evalResult}
          passed={caseResult.passed}
          score={caseResult.score}
          testCase={caseResult.testCase}
        />
      </Flexbox>
    </Flexbox>
  );
});

export default CaseDetail;
