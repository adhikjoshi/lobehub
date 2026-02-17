'use client';

import { BarChart } from '@lobehub/charts';
import { Flexbox } from '@lobehub/ui';
import { createStaticStyles, useTheme } from 'antd-style';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import StatusDonut from './StatusDonut';

const styles = createStaticStyles(({ css, cssVar }) => ({
  chartCard: css`
    padding: 16px;
    border: 1px solid ${cssVar.colorBorder};
    border-radius: 12px;
    background: ${cssVar.colorBgContainer};
  `,
  chartTitle: css`
    margin-block-end: 12px;
    font-size: 14px;
    font-weight: 500;
    color: ${cssVar.colorTextSecondary};
  `,
  legendDot: css`
    width: 8px;
    height: 8px;
    border-radius: 50%;
  `,
  legendText: css`
    color: ${cssVar.colorTextSecondary};
  `,
  scatterArea: css`
    position: relative;
    overflow: hidden;
    flex: 1;
  `,
  totalCount: css`
    padding-block: 1px;
    padding-inline: 6px;
    border-radius: 4px;

    font-size: 11px;
    font-weight: 600;
    color: ${cssVar.colorTextSecondary};

    background: ${cssVar.colorFillSecondary};
  `,
}));

interface BenchmarkChartsProps {
  results: any[];
}

const BenchmarkCharts = memo<BenchmarkChartsProps>(({ results }) => {
  const { t } = useTranslation('eval');
  const theme = useTheme();

  const {
    scatterData,
    histogramData,
    maxDuration,
    maxTokens,
    passedCases,
    failedCases,
    errorCases,
  } = useMemo(() => {
    if (!results || results.length === 0)
      return {
        errorCases: 0,
        failedCases: 0,
        histogramData: [],
        maxDuration: 0,
        maxTokens: 0,
        passedCases: 0,
        scatterData: [],
      };

    let maxDur = 0;
    let maxTok = 0;
    let passed = 0;
    let failed = 0;
    let errors = 0;

    const data = results.map((r) => {
      const duration = (r.evalResult?.duration || 0) / 1000; // ms to s
      const tokens = r.evalResult?.totalTokens || 0;
      const status: string | undefined = r.status;

      if (duration > maxDur) maxDur = duration;
      if (tokens > maxTok) maxTok = tokens;

      if (status === 'passed') passed++;
      else if (status === 'error') errors++;
      else if (status === 'failed') failed++;

      return { duration, status, tokens };
    });

    // Fixed buckets: <1min, 1~3min, 3~5min, >5min
    const buckets = [
      { error: 0, failed: 0, max: 60, passed: 0, range: '<1min' },
      { error: 0, failed: 0, max: 180, passed: 0, range: '1~3min' },
      { error: 0, failed: 0, max: 300, passed: 0, range: '3~5min' },
      { error: 0, failed: 0, max: Infinity, passed: 0, range: '>5min' },
    ];

    for (const d of data) {
      const idx = d.duration < 60 ? 0 : d.duration < 180 ? 1 : d.duration < 300 ? 2 : 3;
      if (d.status === 'passed') buckets[idx].passed++;
      else if (d.status === 'error') buckets[idx].error++;
      else buckets[idx].failed++;
    }

    return {
      errorCases: errors,
      failedCases: failed,
      histogramData: buckets,
      maxDuration: maxDur,
      maxTokens: maxTok,
      passedCases: passed,
      scatterData: data,
    };
  }, [results]);

  const passLabel = t('run.chart.pass');
  const failLabel = t('run.chart.fail');
  const errorLabel = t('run.chart.error');
  const histogramChartData = useMemo(
    () =>
      histogramData.map((b) => ({
        [errorLabel]: b.error,
        [failLabel]: b.failed,
        [passLabel]: b.passed,
        range: b.range,
      })),
    [histogramData, passLabel, failLabel, errorLabel],
  );

  if (!results || results.length === 0) return null;

  return (
    <Flexbox horizontal gap={16} style={{ height: 320 }}>
      {/* Chart 1: Status Donut */}
      <Flexbox className={styles.chartCard} flex={1}>
        <div className={styles.chartTitle}>{t('run.chart.passFailError')}</div>
        <Flexbox align="center" flex={1} justify="center">
          <StatusDonut
            errorCases={errorCases}
            failedCases={failedCases}
            passedCases={passedCases}
          />
        </Flexbox>
      </Flexbox>

      {/* Chart 2: Scatter Plot */}
      <Flexbox className={styles.chartCard} flex={2}>
        <Flexbox horizontal justify={'space-between'} style={{ marginBlockEnd: 12 }}>
          <span className={styles.chartTitle} style={{ marginBlockEnd: 0 }}>
            {t('run.chart.latencyTokenDistribution')}
          </span>
          <Flexbox horizontal gap={12} style={{ fontSize: 11 }}>
            <Flexbox horizontal align={'center'} gap={4}>
              <div className={styles.legendDot} style={{ background: theme.colorSuccess }} />
              <span className={styles.legendText}>{t('run.chart.pass')}</span>
            </Flexbox>
            <Flexbox horizontal align={'center'} gap={4}>
              <div className={styles.legendDot} style={{ background: theme.colorError }} />
              <span className={styles.legendText}>{t('run.chart.fail')}</span>
            </Flexbox>
            <Flexbox horizontal align={'center'} gap={4}>
              <div className={styles.legendDot} style={{ background: theme.colorWarning }} />
              <span className={styles.legendText}>{t('run.chart.error')}</span>
            </Flexbox>
          </Flexbox>
        </Flexbox>

        <div className={styles.scatterArea}>
          <svg
            preserveAspectRatio="none"
            style={{ height: '100%', overflow: 'visible', width: '100%' }}
            viewBox="0 0 300 150"
          >
            {/* Grid & Axis */}
            <line stroke={theme.colorBorder} strokeWidth="1" x1="0" x2="300" y1="150" y2="150" />
            <line stroke={theme.colorBorder} strokeWidth="1" x1="0" x2="0" y1="0" y2="150" />

            {[1, 2, 3].map((i) => (
              <line
                key={i}
                stroke={theme.colorBorder}
                strokeDasharray="4 4"
                strokeOpacity="0.5"
                strokeWidth="1"
                x1="0"
                x2="300"
                y1={150 - i * 37.5}
                y2={150 - i * 37.5}
              />
            ))}

            {/* Data Points */}
            {scatterData.map((d, i) => {
              const cx = (d.tokens / (maxTokens || 1)) * 280 + 10;
              const cy = 150 - (d.duration / (maxDuration || 1)) * 130 - 10;
              const fill =
                d.status === 'passed'
                  ? theme.colorSuccess
                  : d.status === 'error'
                    ? theme.colorWarning
                    : theme.colorError;
              const statusLabel =
                d.status === 'passed'
                  ? t('run.chart.pass')
                  : d.status === 'error'
                    ? t('run.chart.error')
                    : t('run.chart.fail');
              return (
                <circle
                  cx={cx}
                  cy={cy}
                  fill={fill}
                  key={i}
                  opacity={0.8}
                  r="3"
                  style={{ transition: 'all 0.2s ease' }}
                >
                  <title>
                    {`${t('run.chart.tokens')}: ${d.tokens}\n${t('run.chart.duration')}: ${d.duration.toFixed(2)}s\n${statusLabel}`}
                  </title>
                </circle>
              );
            })}

            {/* Labels */}
            <text fill={theme.colorTextSecondary} fontSize="10" textAnchor="end" x="295" y="145">
              {t('run.chart.tokens')} →
            </text>
            <text
              fill={theme.colorTextSecondary}
              fontSize="10"
              style={{ textOrientation: 'mixed', writingMode: 'vertical-rl' }}
              x="10"
              y="10"
            >
              {t('run.chart.duration')} →
            </text>
          </svg>
        </div>
      </Flexbox>

      {/* Chart 3: Histogram */}
      <Flexbox className={styles.chartCard} flex={1}>
        <Flexbox horizontal align="center" className={styles.chartTitle} gap={6}>
          <span>{t('run.chart.latencyDistribution')}</span>
          <span className={styles.totalCount}>{results.length}</span>
        </Flexbox>
        <BarChart
          stack
          categories={[passLabel, failLabel, errorLabel]}
          colors={[theme.colorSuccess, theme.colorError, theme.colorWarning]}
          data={histogramChartData}
          index="range"
          showLegend={false}
          showYAxis={false}
        />
      </Flexbox>
    </Flexbox>
  );
});

export default BenchmarkCharts;
