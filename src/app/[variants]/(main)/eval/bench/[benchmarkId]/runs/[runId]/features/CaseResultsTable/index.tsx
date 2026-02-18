'use client';

import { formatCost, formatShortenNumber } from '@lobechat/utils';
import { Flexbox, Icon, Tag } from '@lobehub/ui';
import { Badge, Input, Select, Table, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { createStaticStyles } from 'antd-style';
import { Footprints } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

const styles = createStaticStyles(({ css, cssVar }) => ({
  caseLink: css`
    color: inherit;
    text-decoration: none;
  `,
  filterBar: css`
    padding-block: 12px;
    padding-inline: 20px;
    border-block-end: 1px solid ${cssVar.colorBorderSecondary};
  `,
  indexCell: css`
    font-family: monospace;
    font-size: 12px;
    color: ${cssVar.colorTextTertiary};
  `,
  durationSub: css`
    font-family: monospace;
    font-size: 10px;
    color: ${cssVar.colorTextTertiary};
  `,
  monoCell: css`
    font-family: monospace;
    font-size: 12px;
    color: ${cssVar.colorTextSecondary};
  `,
}));

interface CaseResultsTableProps {
  benchmarkId: string;
  results: any[];
  runId: string;
}

const badgeTextStyle = createStaticStyles(({ css, cssVar }) => ({
  text: css`
    color: ${cssVar.colorTextSecondary};
  `,
}));

const BadgeText = memo<{ children: string }>(({ children }) => (
  <span className={badgeTextStyle.text}>{children}</span>
));

const StatusBadge = memo<{ record: any }>(({ record }) => {
  const { t } = useTranslation('eval');
  const status: string | null | undefined = record.status;

  if (!status)
    return <Badge status="processing" text={<BadgeText>{t('run.status.running')}</BadgeText>} />;

  if (status === 'passed') return <Tag color="green">{t('table.filter.passed')}</Tag>;

  if (status === 'failed') return <Tag color="red">{t('table.filter.failed')}</Tag>;

  if (status === 'error') {
    const errorMsg = record.evalResult?.error;
    const badge = <Badge color="orange" text={<BadgeText>{t('table.filter.error')}</BadgeText>} />;
    return errorMsg ? <Tooltip title={errorMsg}>{badge}</Tooltip> : badge;
  }

  if (status === 'timeout')
    return <Badge color="orange" text={<BadgeText>{t('run.status.timeout')}</BadgeText>} />;

  return <Badge status="default" text={<BadgeText>{status}</BadgeText>} />;
});

const DurationCell = memo<{ ms: number }>(({ ms }) => {
  const sec = ms / 1000;
  if (sec < 60) {
    return <span className={styles.monoCell}>{sec.toFixed(1)}s</span>;
  }
  const min = Math.floor(sec / 60);
  const remSec = Math.floor(sec % 60);
  return (
    <Flexbox gap={2}>
      <span className={styles.monoCell}>
        {min}m {remSec}s
      </span>
      <span className={styles.durationSub}>{sec.toFixed(1)}s</span>
    </Flexbox>
  );
});

const RunningTimer = memo<{ startTime: string }>(({ startTime }) => {
  const [elapsed, setElapsed] = useState(() => Date.now() - new Date(startTime).getTime());

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed(Date.now() - new Date(startTime).getTime());
    }, 100);
    return () => clearInterval(timer);
  }, [startTime]);

  return <DurationCell ms={elapsed} />;
});

const CaseResultsTable = memo<CaseResultsTableProps>(({ results, benchmarkId, runId }) => {
  const { t } = useTranslation('eval');
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filteredResults = useMemo(() => {
    let filtered = results;
    if (searchText) {
      filtered = filtered.filter((r: any) =>
        r.testCase?.content?.input?.toLowerCase().includes(searchText.toLowerCase()),
      );
    }
    if (statusFilter !== 'all') {
      if (statusFilter === 'running') {
        filtered = filtered.filter((r: any) => !r.status);
      } else {
        filtered = filtered.filter((r: any) => r.status === statusFilter);
      }
    }
    return filtered;
  }, [results, searchText, statusFilter]);

  const columns: ColumnsType<any> = [
    {
      key: 'index',
      render: (_: any, __: any, index: number) => (
        <span className={styles.indexCell}>{index + 1}</span>
      ),
      title: '#',
      width: 48,
    },
    {
      dataIndex: ['testCase', 'content', 'input'],
      key: 'input',
      render: (text: string, record: any) => (
        <Link
          className={styles.caseLink}
          to={`/eval/bench/${benchmarkId}/runs/${runId}/cases/${record.testCaseId}`}
        >
          {text}
        </Link>
      ),
      title: t('table.columns.input'),
    },
    {
      key: 'status',
      render: (_: any, record: any) => <StatusBadge record={record} />,
      title: t('table.columns.status'),
      width: 100,
    },
    {
      key: 'steps',
      render: (_: any, record: any) => {
        const steps = record.evalResult?.steps;
        if (steps === undefined || steps === null) return '-';
        const llmCalls = record.evalResult?.llmCalls;
        const toolCalls = record.evalResult?.toolCalls;
        const hasDetail = llmCalls !== undefined || toolCalls !== undefined;
        return (
          <Flexbox gap={2}>
            <Flexbox horizontal align="center" gap={4}>
              <Icon icon={Footprints} size={12} style={{ opacity: 0.5 }} />
              <span className={styles.monoCell}>{steps}</span>
            </Flexbox>
            {hasDetail && (
              <span className={styles.durationSub}>
                {llmCalls ?? 0} llm / {toolCalls ?? 0} tool
              </span>
            )}
          </Flexbox>
        );
      },
      sortDirections: ['descend', 'ascend'] as const,
      sorter: (a: any, b: any) => (a.evalResult?.steps ?? 0) - (b.evalResult?.steps ?? 0),
      title: t('table.columns.steps'),
      width: 120,
    },
    {
      key: 'duration',
      render: (_: any, record: any) => {
        const duration = record.evalResult?.duration;
        if (duration !== undefined && duration !== null) {
          return <DurationCell ms={duration} />;
        }
        if (!record.status && record.createdAt) {
          return <RunningTimer startTime={record.createdAt} />;
        }
        return '-';
      },
      sortDirections: ['descend', 'ascend'] as const,
      sorter: (a: any, b: any) => (a.evalResult?.duration ?? 0) - (b.evalResult?.duration ?? 0),
      title: t('table.columns.duration'),
      width: 100,
    },
    {
      key: 'cost',
      render: (_: any, record: any) => {
        const cost = record.evalResult?.cost;
        const tokens = record.evalResult?.totalTokens;
        const hasCost = cost !== undefined && cost !== null;
        const hasTokens = tokens !== undefined && tokens !== null;
        if (!hasCost && !hasTokens) return '-';
        return (
          <Flexbox gap={2}>
            {hasCost && <span className={styles.monoCell}>${formatCost(cost)}</span>}
            {hasTokens && (
              <span className={styles.durationSub}>{formatShortenNumber(tokens)} tokens</span>
            )}
          </Flexbox>
        );
      },
      sortDirections: ['descend', 'ascend'] as const,
      sorter: (a: any, b: any) => (a.evalResult?.cost ?? 0) - (b.evalResult?.cost ?? 0),
      title: t('table.columns.cost'),
      width: 120,
    },
  ];

  return (
    <Flexbox gap={0}>
      {/* Filters */}
      <Flexbox horizontal className={styles.filterBar} gap={8}>
        <Input.Search
          allowClear
          placeholder={t('table.search.placeholder')}
          style={{ width: 240 }}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <Select
          style={{ width: 120 }}
          value={statusFilter}
          options={[
            { label: t('table.filter.all'), value: 'all' },
            { label: t('table.filter.passed'), value: 'passed' },
            { label: t('table.filter.failed'), value: 'failed' },
            { label: t('table.filter.error'), value: 'error' },
            { label: t('table.filter.running'), value: 'running' },
          ]}
          onChange={setStatusFilter}
        />
      </Flexbox>
      <Table
        columns={columns}
        dataSource={filteredResults}
        pagination={{ pageSize: 20, simple: true, size: 'small' }}
        rowKey="testCaseId"
        size="small"
      />
    </Flexbox>
  );
});

export default CaseResultsTable;
