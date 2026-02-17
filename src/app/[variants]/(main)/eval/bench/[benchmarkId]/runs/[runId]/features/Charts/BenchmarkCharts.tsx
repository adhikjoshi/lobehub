'use client';

import { Flexbox } from '@lobehub/ui';
import { useTheme } from 'antd-style';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import StatusDonut from './StatusDonut';

interface BenchmarkChartsProps {
  results: any[];
}

const BenchmarkCharts = memo<BenchmarkChartsProps>(({ results }) => {
  const { t } = useTranslation('eval');
  const theme = useTheme();

  const { scatterData, histogramData, maxDuration, maxTokens, passedCases, failedCases } =
    useMemo(() => {
      if (!results || results.length === 0)
        return {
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

      const data = results.map((r) => {
        const duration = (r.evalResult?.duration || 0) / 1000; // ms to s
        const tokens = r.evalResult?.totalTokens || 0;
        const isPassed = r.passed;

        if (duration > maxDur) maxDur = duration;
        if (tokens > maxTok) maxTok = tokens;
        if (isPassed) passed++;
        else failed++;

        return {
          duration,
          passed: isPassed,
          tokens,
        };
      });

      // Histogram buckets
      const buckets = [
        { count: 0, label: '<1s', max: 1 },
        { count: 0, label: '1-5s', max: 5 },
        { count: 0, label: '5-15s', max: 15 },
        { count: 0, label: '15-30s', max: 30 },
        { count: 0, label: '>30s', max: Infinity },
      ];

      data.forEach((d) => {
        if (d.duration < 1) buckets[0].count++;
        else if (d.duration < 5) buckets[1].count++;
        else if (d.duration < 15) buckets[2].count++;
        else if (d.duration < 30) buckets[3].count++;
        else buckets[4].count++;
      });

      const maxCount = Math.max(...buckets.map((b) => b.count));

      return {
        failedCases: failed,
        histogramData: buckets.map((b) => ({
          ...b,
          height: maxCount > 0 ? (b.count / maxCount) * 100 : 0,
          type:
            b.label === '<1s' || b.label === '1-5s' ? 'fast' : b.label === '5-15s' ? 'mid' : 'slow',
        })),
        maxDuration: maxDur,
        maxTokens: maxTok,
        passedCases: passed,
        scatterData: data,
      };
    }, [results]);

  if (!results || results.length === 0) return null;

  return (
    <Flexbox horizontal gap={16} style={{ height: 320, width: '100%' }}>
      {/* Chart 1: Status Donut */}
      <Flexbox
        flex={1}
        style={{
          background: theme.colorBgContainer,
          border: `1px solid ${theme.colorBorder}`,
          borderRadius: 12,
          padding: 16,
        }}
      >
        <div
          style={{
            color: theme.colorTextSecondary,
            fontSize: 14,
            fontWeight: 500,
            marginBottom: 12,
          }}
        >
          {t('run.chart.passFail')}
        </div>
        <Flexbox align="center" flex={1} justify="center">
          <StatusDonut failedCases={failedCases} passedCases={passedCases} />
        </Flexbox>
      </Flexbox>

      {/* Chart 2: Scatter Plot */}
      <Flexbox
        flex={2}
        style={{
          background: theme.colorBgContainer,
          border: `1px solid ${theme.colorBorder}`,
          borderRadius: 12,
          padding: 16,
          position: 'relative',
        }}
      >
        <Flexbox horizontal justify={'space-between'} style={{ marginBottom: 12 }}>
          <span style={{ color: theme.colorTextSecondary, fontSize: 14, fontWeight: 500 }}>
            {t('run.chart.latencyTokenDistribution')}
          </span>
          <Flexbox horizontal gap={12} style={{ fontSize: 11 }}>
            <Flexbox horizontal align={'center'} gap={4}>
              <div
                style={{
                  background: theme.colorSuccess,
                  borderRadius: '50%',
                  height: 8,
                  width: 8,
                }}
              />
              <span style={{ color: theme.colorTextSecondary }}>{t('run.chart.pass')}</span>
            </Flexbox>
            <Flexbox horizontal align={'center'} gap={4}>
              <div
                style={{
                  background: theme.colorError,
                  borderRadius: '50%',
                  height: 8,
                  width: 8,
                }}
              />
              <span style={{ color: theme.colorTextSecondary }}>{t('run.chart.fail')}</span>
            </Flexbox>
          </Flexbox>
        </Flexbox>

        <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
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
              const cx = (d.tokens / (maxTokens || 1)) * 280 + 10; // padding
              const cy = 150 - (d.duration / (maxDuration || 1)) * 130 - 10; // padding
              return (
                <circle
                  cx={cx}
                  cy={cy}
                  fill={d.passed ? theme.colorSuccess : theme.colorError}
                  key={i}
                  opacity={0.8}
                  r="3"
                  style={{ transition: 'all 0.2s ease' }}
                >
                  <title>
                    {`${t('run.chart.tokens')}: ${d.tokens}\n${t('run.chart.duration')}: ${d.duration.toFixed(2)}s\n${d.passed ? t('run.chart.pass') : t('run.chart.fail')}`}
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
      <Flexbox
        flex={1}
        style={{
          background: theme.colorBgContainer,
          border: `1px solid ${theme.colorBorder}`,
          borderRadius: 12,
          padding: 16,
        }}
      >
        <div
          style={{
            color: theme.colorTextSecondary,
            fontSize: 14,
            fontWeight: 500,
            marginBottom: 12,
          }}
        >
          {t('run.chart.latencyDistribution')}
        </div>

        <div
          style={{
            alignItems: 'flex-end',
            borderBottom: `1px solid ${theme.colorBorder}`,
            display: 'flex',
            flex: 1,
            justifyContent: 'space-between',
            paddingBottom: 20,
            position: 'relative',
          }}
        >
          {histogramData.map((bar, i) => (
            <div
              key={i}
              style={{
                alignItems: 'center',
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                justifyContent: 'flex-end',
                position: 'relative',
                width: '18%',
              }}
            >
              <span
                style={{
                  color: theme.colorText,
                  fontSize: 10,
                  fontWeight: 'bold',
                  position: 'absolute',
                  top: -18,
                }}
              >
                {bar.count}
              </span>
              <div
                style={{
                  background:
                    bar.type === 'fast'
                      ? theme.colorSuccess
                      : bar.type === 'mid'
                        ? theme.colorWarning
                        : theme.colorError,
                  borderRadius: '4px 4px 0 0',
                  height: `${Math.max(bar.height, 2)}%`, // min height 2%
                  opacity: 0.6,
                  transition: 'height 0.5s ease',
                  width: '100%',
                }}
              />
              <span
                style={{
                  bottom: -25,
                  color: theme.colorTextSecondary,
                  fontSize: 10,
                  position: 'absolute',
                  whiteSpace: 'nowrap',
                }}
              >
                {bar.label}
              </span>
            </div>
          ))}
        </div>
      </Flexbox>
    </Flexbox>
  );
});

export default BenchmarkCharts;
