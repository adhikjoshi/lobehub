'use client';

import { formatCost, formatShortenNumber } from '@lobechat/utils';
import { Flexbox } from '@lobehub/ui';
import { Badge, Input, Select, Table, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { createStaticStyles } from 'antd-style';
import { memo, useMemo, useState } from 'react';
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
  monoCell: css`
    font-family: monospace;
    font-size: 12px;
    color: ${cssVar.colorTextTertiary};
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

  if (status === 'passed')
    return <Badge color="green" text={<BadgeText>{t('table.filter.passed')}</BadgeText>} />;

  if (status === 'failed')
    return <Badge color="red" text={<BadgeText>{t('table.filter.failed')}</BadgeText>} />;

  if (status === 'error') {
    const errorMsg = record.evalResult?.error;
    const badge = <Badge color="orange" text={<BadgeText>{t('table.filter.error')}</BadgeText>} />;
    return errorMsg ? <Tooltip title={errorMsg}>{badge}</Tooltip> : badge;
  }

  return <Badge status="default" text={<BadgeText>{status}</BadgeText>} />;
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
      key: 'duration',
      render: (_: any, record: any) => {
        const duration = record.evalResult?.duration;
        return duration !== undefined && duration !== null ? (
          <span className={styles.monoCell}>{(duration / 1000).toFixed(1)}s</span>
        ) : (
          '-'
        );
      },
      title: t('table.columns.duration'),
      width: 100,
    },
    {
      key: 'cost',
      render: (_: any, record: any) => {
        const cost = record.evalResult?.cost;
        return cost !== undefined && cost !== null ? (
          <span className={styles.monoCell}>${formatCost(cost)}</span>
        ) : (
          '-'
        );
      },
      title: t('caseDetail.cost'),
      width: 100,
    },
    {
      key: 'tokens',
      render: (_: any, record: any) => {
        const tokens = record.evalResult?.totalTokens;
        return tokens !== undefined && tokens !== null ? (
          <span className={styles.monoCell}>{formatShortenNumber(tokens)}</span>
        ) : (
          '-'
        );
      },
      title: t('table.columns.tokens'),
      width: 100,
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
