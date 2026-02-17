'use client';

import { Flexbox } from '@lobehub/ui';
import { memo, useEffect, useMemo, useState } from 'react';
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

  const { prevCaseId, nextCaseId } = useMemo(() => {
    if (!runResults?.results || !caseId) return {};
    const results = runResults.results;
    const currentIndex = results.findIndex((r: any) => r.testCaseId === caseId);
    if (currentIndex < 0) return {};
    return {
      nextCaseId:
        currentIndex < results.length - 1 ? results[currentIndex + 1].testCaseId : undefined,
      prevCaseId: currentIndex > 0 ? results[currentIndex - 1].testCaseId : undefined,
    };
  }, [runResults, caseId]);

  if (!caseResult) return null;

  const topicId = caseResult.topicId;
  const agentId = caseResult.topic?.agentId;
  const basePath = `/eval/bench/${benchmarkId}/runs/${runId}/cases`;

  return (
    <Flexbox height="100%" style={{ overflow: 'hidden' }}>
      <CaseHeader
        caseNumber={(caseResult.testCase?.sortOrder ?? 0) + 1}
        evalResult={caseResult.evalResult}
        passed={caseResult.passed}
        runName={runDetail?.name || runId!.slice(0, 8)}
        onBack={() => navigate(`/eval/bench/${benchmarkId}/runs/${runId}`)}
        onNext={nextCaseId ? () => navigate(`${basePath}/${nextCaseId}`) : undefined}
        onPrev={prevCaseId ? () => navigate(`${basePath}/${prevCaseId}`) : undefined}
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
