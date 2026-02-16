'use client';

import { Accordion, Flexbox } from '@lobehub/ui';
import { memo } from 'react';
import { useParams } from 'react-router-dom';

import { usePathname } from '@/libs/router/navigation';
import { useEvalStore } from '@/store/eval';

import DatasetList from './DatasetList';
import RunList from './RunList';

const useActiveKey = () => {
  const pathname = usePathname();

  const datasetMatch = pathname.match(/\/eval\/bench\/[^/]+\/datasets\/([^/]+)/);
  if (datasetMatch) return `dataset-${datasetMatch[1]}`;

  const runMatch = pathname.match(/\/eval\/bench\/[^/]+\/runs\/([^/]+)/);
  if (runMatch) return `run-${runMatch[1]}`;

  return '';
};

const Body = memo(() => {
  const { benchmarkId } = useParams<{ benchmarkId: string }>();
  const useFetchDatasets = useEvalStore((s) => s.useFetchDatasets);
  const useFetchRuns = useEvalStore((s) => s.useFetchRuns);

  useFetchDatasets(benchmarkId);
  useFetchRuns(undefined);

  const activeKey = useActiveKey();

  return (
    <Flexbox gap={8} paddingInline={4}>
      <Accordion defaultExpandedKeys={['datasets', 'runs']} gap={8}>
        <DatasetList activeKey={activeKey} benchmarkId={benchmarkId || ''} itemKey="datasets" />
        <RunList activeKey={activeKey} benchmarkId={benchmarkId || ''} itemKey="runs" />
      </Accordion>
    </Flexbox>
  );
});

export default Body;
