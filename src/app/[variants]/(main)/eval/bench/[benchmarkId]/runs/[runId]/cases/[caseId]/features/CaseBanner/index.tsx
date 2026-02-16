'use client';

import type { EvalRunTopicResult } from '@lobechat/types';
import { ActionIcon, Flexbox, Tag } from '@lobehub/ui';
import { Typography } from 'antd';
import { createStyles } from 'antd-style';
import { ArrowLeft, Clock, DollarSign, Footprints } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

const useStyles = createStyles(({ css, token }) => ({
  header: css`
    border-block-end: 1px solid ${token.colorBorderSecondary};
  `,
  metricCard: css`
    padding-block: 4px;
    padding-inline: 12px;
    border-radius: ${token.borderRadiusSM}px;

    font-size: 12px;

    background: ${token.colorFillTertiary};
  `,
  metricLabel: css`
    font-size: 12px;
    line-height: 1;
    color: ${token.colorTextTertiary};
  `,
  metricValue: css`
    font-family: monospace;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.4;
    color: ${token.colorText};
  `,
  score: css`
    margin: 0;
    font-family: monospace;
    font-size: 20px;
    font-weight: 600;
  `,
}));

interface CaseHeaderProps {
  evalResult?: EvalRunTopicResult | null;
  onBack: () => void;
  passed?: boolean | null;
  score?: number | null;
}

const CaseHeader = memo<CaseHeaderProps>(({ passed, score, evalResult, onBack }) => {
  const { t } = useTranslation('eval');
  const { styles } = useStyles();

  const duration = evalResult?.duration;
  const steps = evalResult?.steps;
  const cost = evalResult?.cost;

  return (
    <Flexbox
      horizontal
      align="center"
      className={styles.header}
      gap={16}
      justify="space-between"
      padding="12px 24px"
    >
      <Flexbox horizontal align="center" gap={12}>
        <ActionIcon icon={ArrowLeft} size="small" onClick={onBack} />
        {passed !== undefined && passed !== null && (
          <Tag color={passed ? 'success' : 'error'}>
            {passed ? t('table.filter.passed') : t('table.filter.failed')}
          </Tag>
        )}
        {score !== undefined && score !== null && (
          <Typography.Title className={styles.score} level={4}>
            {score.toFixed(2)}
          </Typography.Title>
        )}
      </Flexbox>

      <Flexbox horizontal align="center" gap={8}>
        {duration !== undefined && duration !== null && (
          <Flexbox horizontal align="center" className={styles.metricCard} gap={6}>
            <Clock size={14} />
            <Flexbox gap={0}>
              <span className={styles.metricLabel}>{t('caseDetail.duration')}</span>
              <span className={styles.metricValue}>{(duration / 1000).toFixed(1)}s</span>
            </Flexbox>
          </Flexbox>
        )}
        {steps !== undefined && steps !== null && (
          <Flexbox horizontal align="center" className={styles.metricCard} gap={6}>
            <Footprints size={14} />
            <Flexbox gap={0}>
              <span className={styles.metricLabel}>{t('caseDetail.steps')}</span>
              <span className={styles.metricValue}>{steps}</span>
            </Flexbox>
          </Flexbox>
        )}
        {cost !== undefined && cost !== null && (
          <Flexbox horizontal align="center" className={styles.metricCard} gap={6}>
            <DollarSign size={14} />
            <Flexbox gap={0}>
              <span className={styles.metricLabel}>{t('caseDetail.cost')}</span>
              <span className={styles.metricValue}>${cost.toFixed(4)}</span>
            </Flexbox>
          </Flexbox>
        )}
      </Flexbox>
    </Flexbox>
  );
});

export default CaseHeader;
