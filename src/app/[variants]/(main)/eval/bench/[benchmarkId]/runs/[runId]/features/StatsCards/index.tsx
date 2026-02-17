'use client';

import { formatCost, formatShortenNumber } from '@lobechat/utils';
import { Flexbox, Icon } from '@lobehub/ui';
import { CheckCircle2, Clock, DollarSign, Hash } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

interface StatsCardsProps {
  metrics?: {
    averageScore?: number;
    duration?: number;
    totalCost?: number;
    totalDuration?: number;
    totalTokens?: number;
    failedCases?: number;
    passRate?: number;
    passedCases?: number;
    totalCases?: number;
  };
}

const formatDuration = (ms: number): string => {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
};

const StatsCards = memo<StatsCardsProps>(({ metrics }) => {
  const { t } = useTranslation('eval');

  const passedCount = metrics?.passedCases ?? 0;
  const completedCount = passedCount + (metrics?.failedCases ?? 0);

  const cards = [
    {
      bgColor: 'var(--ant-color-success-bg)',
      color: 'var(--ant-color-success)',
      icon: CheckCircle2,
      label: t('run.metrics.passRate'),
      subtitle:
        metrics?.passRate !== undefined ? `${Math.round(metrics.passRate * 100)}%` : undefined,
      value: completedCount > 0 ? passedCount : '-',
      valueSuffix: completedCount > 0 ? ` / ${completedCount}` : undefined,
    },
    {
      bgColor: 'var(--ant-color-warning-bg)',
      color: 'var(--ant-color-warning)',
      icon: Clock,
      label: t('run.metrics.duration'),
      subtitle:
        metrics?.totalDuration !== undefined
          ? `${t('run.metrics.totalDuration')} ${formatDuration(metrics.totalDuration)}`
          : undefined,
      value: metrics?.duration !== undefined ? formatDuration(metrics.duration) : '-',
    },
    {
      bgColor: 'var(--ant-color-primary-bg)',
      color: 'var(--ant-color-primary)',
      icon: DollarSign,
      label: t('run.metrics.cost'),
      subtitle:
        metrics?.totalCost !== undefined && completedCount > 0
          ? `~$${formatCost(metrics.totalCost / completedCount)}/case`
          : undefined,
      value: metrics?.totalCost !== undefined ? `$${formatCost(metrics.totalCost)}` : '-',
    },
    {
      bgColor: 'var(--ant-color-info-bg)',
      color: 'var(--ant-color-info)',
      icon: Hash,
      label: t('run.metrics.tokens'),
      subtitle:
        metrics?.totalTokens !== undefined && completedCount > 0
          ? `~${formatShortenNumber(Math.round(metrics.totalTokens / completedCount))}/case`
          : undefined,
      value: metrics?.totalTokens !== undefined ? formatShortenNumber(metrics.totalTokens) : '-',
    },
  ];

  return (
    <div
      style={{
        display: 'grid',
        gap: 16,
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
      }}
    >
      {cards.map((card) => (
        <Flexbox
          horizontal
          align="center"
          gap={12}
          key={card.label}
          style={{
            background: 'var(--ant-color-fill-quaternary)',
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div
            style={{
              alignItems: 'center',
              background: card.bgColor,
              borderRadius: 8,
              display: 'flex',
              flexShrink: 0,
              height: 36,
              justifyContent: 'center',
              width: 36,
            }}
          >
            <Icon icon={card.icon} size={16} style={{ color: card.color }} />
          </div>
          <Flexbox gap={2}>
            <span style={{ color: 'var(--ant-color-text-tertiary)', fontSize: 12 }}>
              {card.label}
            </span>
            <span style={{ fontSize: 20, fontWeight: 'bold' }}>
              {card.value}
              {card.valueSuffix && (
                <span style={{ color: 'var(--ant-color-text-tertiary)', fontSize: 14 }}>
                  {card.valueSuffix}
                </span>
              )}
            </span>
            {card.subtitle && (
              <span style={{ color: 'var(--ant-color-text-quaternary)', fontSize: 10 }}>
                {card.subtitle}
              </span>
            )}
          </Flexbox>
        </Flexbox>
      ))}
    </div>
  );
});

export default StatsCards;
