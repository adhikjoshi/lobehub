'use client';

import { formatCost, formatShortenNumber } from '@lobechat/utils';
import { Flexbox, Tag } from '@lobehub/ui';
import { Input, Select, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

interface CaseResultsTableProps {
  benchmarkId: string;
  results: any[];
  runId: string;
}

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
      filtered = filtered.filter((r: any) => {
        return statusFilter === 'passed' ? r.passed : !r.passed;
      });
    }
    return filtered;
  }, [results, searchText, statusFilter]);

  const columns: ColumnsType<any> = [
    {
      key: 'index',
      render: (_: any, __: any, index: number) => (
        <span
          style={{ color: 'var(--ant-color-text-tertiary)', fontFamily: 'monospace', fontSize: 12 }}
        >
          {index + 1}
        </span>
      ),
      title: '#',
      width: 48,
    },
    {
      dataIndex: ['testCase', 'content', 'input'],
      key: 'input',
      render: (text: string, record: any) => (
        <Link
          style={{ color: 'inherit', textDecoration: 'none' }}
          to={`/eval/bench/${benchmarkId}/runs/${runId}/cases/${record.testCaseId}`}
        >
          {text}
        </Link>
      ),
      title: t('table.columns.input'),
    },
    {
      key: 'pass',
      render: (_: any, record: any) => {
        return record.passed === undefined || record.passed === null ? (
          '-'
        ) : (
          <Tag color={record.passed ? 'success' : 'error'}>
            {record.passed ? t('table.filter.passed') : t('table.filter.failed')}
          </Tag>
        );
      },
      title: 'pass@1',
      width: 100,
    },
    {
      key: 'duration',
      render: (_: any, record: any) => {
        const duration = record.evalResult?.duration;
        return duration !== undefined && duration !== null ? (
          <span
            style={{
              color: 'var(--ant-color-text-tertiary)',
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          >
            {(duration / 1000).toFixed(1)}s
          </span>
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
          <span
            style={{
              color: 'var(--ant-color-text-tertiary)',
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          >
            ${formatCost(cost)}
          </span>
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
          <span
            style={{
              color: 'var(--ant-color-text-tertiary)',
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          >
            {formatShortenNumber(tokens)}
          </span>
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
      <Flexbox
        horizontal
        gap={8}
        style={{
          borderBlockEnd: '1px solid var(--ant-color-border-secondary)',
          padding: '12px 20px',
        }}
      >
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
