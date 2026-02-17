import type { AgentEvalRunListItem } from '@lobechat/types';
import { Flexbox, Icon } from '@lobehub/ui';
import { App, Card, Dropdown, Progress } from 'antd';
import { createStaticStyles } from 'antd-style';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Ellipsis,
  Pencil,
  Play,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useEvalStore } from '@/store/eval';

import StatusBadge from '../../../../features/StatusBadge';

const formatDuration = (ms: number): string => {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
};

const styles = createStaticStyles(({ css, cssVar }) => ({
  card: css`
    transition: all 0.2s;

    .ant-card-body {
      padding: 20px;
    }

    &:hover {
      border-color: ${cssVar.colorBorder};
    }
  `,
  meta: css`
    font-size: 12px;
    color: ${cssVar.colorTextTertiary};
  `,
  metaHighlight: css`
    font-size: 12px;
    color: ${cssVar.colorTextSecondary};
  `,
  name: css`
    overflow: hidden;

    font-size: 14px;
    font-weight: 500;
    color: ${cssVar.colorText};
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
  passRate: css`
    font-family: monospace;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    color: ${cssVar.colorText};
  `,
  passRateLabel: css`
    font-size: 10px;
    color: ${cssVar.colorTextTertiary};
  `,
  separator: css`
    color: ${cssVar.colorBorder};
  `,
  stat: css`
    display: inline-flex;
    gap: 4px;
    align-items: center;
    font-size: 13px;
  `,
}));

interface RunCardProps {
  benchmarkId: string;
  onEdit?: (run: AgentEvalRunListItem) => void;
  onRefresh?: () => Promise<void>;
  run: AgentEvalRunListItem;
}

const RunCard = memo<RunCardProps>(({ benchmarkId, run, onRefresh, onEdit }) => {
  const { t } = useTranslation('eval');
  const { modal, message } = App.useApp();
  const deleteRun = useEvalStore((s) => s.deleteRun);
  const startRun = useEvalStore((s) => s.startRun);
  const abortRun = useEvalStore((s) => s.abortRun);

  const metrics = run.metrics;
  const totalCases = metrics?.totalCases ?? 0;
  const passedCases = metrics?.passedCases ?? 0;
  const failedCases = metrics?.failedCases ?? 0;
  const completedCases = passedCases + failedCases;
  const errorCases = totalCases - completedCases;
  const progress = totalCases > 0 ? (completedCases / totalCases) * 100 : 0;
  const passRate = metrics?.passRate != null ? metrics.passRate * 100 : 0;
  const hasStats = (run.status === 'completed' || run.status === 'running') && completedCases > 0;
  const canStart = run.status === 'idle' || run.status === 'failed' || run.status === 'aborted';
  const isActive = run.status === 'running' || run.status === 'pending';

  const formatDate = (date?: Date | string) => {
    if (!date) return '';
    const d = date instanceof Date ? date : new Date(date);
    return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  };

  const handleStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    modal.confirm({
      content: t('run.actions.start.confirm'),
      okText: t('run.actions.start'),
      onOk: async () => {
        try {
          await startRun(run.id, run.status !== 'idle');
          await onRefresh?.();
        } catch (error: any) {
          message.error(error?.message || 'Failed to start run');
        }
      },
      title: t('run.actions.start'),
    });
  };

  const handleAbort = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    modal.confirm({
      content: t('run.actions.abort.confirm'),
      okText: t('run.actions.abort'),
      okButtonProps: { danger: true },
      onOk: async () => {
        await abortRun(run.id);
        await onRefresh?.();
      },
      title: t('run.actions.abort'),
    });
  };

  const handleDelete = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    modal.confirm({
      content: t('run.actions.delete.confirm'),
      okButtonProps: { danger: true },
      okText: t('run.actions.delete'),
      onOk: async () => {
        await deleteRun(run.id);
        await onRefresh?.();
      },
      title: t('run.actions.delete'),
    });
  };

  const handleEdit = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    onEdit?.(run);
  };

  const menuItems = [
    ...(canStart
      ? [
          {
            icon: <Play size={14} />,
            key: 'start',
            label: t('run.actions.start'),
            onClick: ({ domEvent }: any) => handleStart(domEvent),
          },
          { type: 'divider' as const },
        ]
      : []),
    {
      icon: <Pencil size={14} />,
      key: 'edit',
      label: t('run.actions.edit'),
      onClick: ({ domEvent }: any) => handleEdit(domEvent),
    },
    ...(isActive
      ? [
          {
            danger: true,
            icon: <Square size={14} />,
            key: 'abort',
            label: t('run.actions.abort'),
            onClick: ({ domEvent }: any) => handleAbort(domEvent),
          },
        ]
      : []),
    { type: 'divider' as const },
    {
      danger: true,
      icon: <Trash2 size={14} />,
      key: 'delete',
      label: t('run.actions.delete'),
      onClick: ({ domEvent }: any) => handleDelete(domEvent),
    },
  ];

  return (
    <Link style={{ textDecoration: 'none' }} to={`/eval/bench/${benchmarkId}/runs/${run.id}`}>
      <Card className={styles.card}>
        <Flexbox horizontal align="center" gap={16}>
          {/* Left: Info */}
          <Flexbox flex={1} gap={4} style={{ minWidth: 0 }}>
            <Flexbox horizontal align="center" gap={8}>
              <span className={styles.name}>{run.name}</span>
              <StatusBadge status={run.status} />
            </Flexbox>
            <Flexbox horizontal align="center" className={styles.meta} gap={4}>
              {run.createdAt && <span>{formatDate(run.createdAt)}</span>}
              {run.datasetName && (
                <>
                  <span className={styles.separator}>/</span>
                  <span>{run.datasetName}</span>
                </>
              )}
              {run.targetAgent?.title && (
                <>
                  <span className={styles.separator}>/</span>
                  <span>{run.targetAgent.title}</span>
                </>
              )}
              {run.targetAgent?.model && (
                <>
                  <span className={styles.separator}>/</span>
                  <span style={{ fontFamily: 'monospace' }}>{run.targetAgent.model}</span>
                </>
              )}
              {metrics?.duration != null && (
                <>
                  <span className={styles.separator}>/</span>
                  <span className={styles.metaHighlight}>{formatDuration(metrics.duration)}</span>
                </>
              )}
              {metrics?.totalCost != null && (
                <>
                  <span className={styles.separator}>/</span>
                  <span className={styles.metaHighlight}>${metrics.totalCost.toFixed(2)}</span>
                </>
              )}
            </Flexbox>
          </Flexbox>

          {/* Progress (only for incomplete runs) */}
          {totalCases > 0 && run.status !== 'completed' && (
            <Flexbox gap={4} style={{ width: 160 }}>
              <Flexbox horizontal align="center" justify="space-between">
                <span className={styles.meta}>
                  {completedCases}/{totalCases}
                </span>
                <span className={styles.meta}>{progress.toFixed(0)}%</span>
              </Flexbox>
              <Progress percent={progress} showInfo={false} size="small" />
            </Flexbox>
          )}

          {/* Pass / Fail / Error counts */}
          {hasStats && (
            <Flexbox horizontal align="center" gap={10}>
              <span className={styles.stat} style={{ color: 'var(--ant-color-success)' }}>
                <Icon icon={CheckCircle2} size={14} />
                {passedCases}
              </span>
              <span className={styles.stat} style={{ color: 'var(--ant-color-error)' }}>
                <Icon icon={XCircle} size={14} />
                {failedCases}
              </span>
              {errorCases > 0 && (
                <span className={styles.stat} style={{ color: 'var(--ant-color-warning)' }}>
                  <Icon icon={AlertTriangle} size={14} />
                  {errorCases}
                </span>
              )}
            </Flexbox>
          )}

          {/* Pass rate */}
          {hasStats && (
            <Flexbox align="flex-end" gap={0} style={{ minWidth: 56 }}>
              <span className={styles.passRate}>{passRate.toFixed(0)}%</span>
              <span className={styles.passRateLabel}>pass rate</span>
            </Flexbox>
          )}

          {/* Actions dropdown */}
          <Dropdown menu={{ items: menuItems }} placement="bottomRight" trigger={['click']}>
            <span
              style={{
                alignItems: 'center',
                borderRadius: 4,
                color: 'var(--ant-color-text-tertiary)',
                cursor: 'pointer',
                display: 'flex',
                flexShrink: 0,
                height: 28,
                justifyContent: 'center',
                transition: 'all 0.2s',
                width: 28,
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--ant-color-text)';
                e.currentTarget.style.background = 'var(--ant-color-fill-secondary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--ant-color-text-tertiary)';
                e.currentTarget.style.background = 'transparent';
              }}
            >
              <Ellipsis size={16} />
            </span>
          </Dropdown>

          <Icon
            icon={ArrowRight}
            size={16}
            style={{ color: 'var(--ant-color-text-tertiary)', flexShrink: 0 }}
          />
        </Flexbox>
      </Card>
    </Link>
  );
});

export default RunCard;
