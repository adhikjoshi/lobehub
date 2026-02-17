'use client';

import { DonutChart } from '@lobehub/charts';
import { useTheme } from 'antd-style';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

interface StatusDonutProps {
  failedCases: number;
  passedCases: number;
}

const StatusDonut = memo<StatusDonutProps>(({ passedCases, failedCases }) => {
  const { t } = useTranslation('eval');
  const theme = useTheme();

  const data = [
    { color: theme.colorSuccess, name: t('run.chart.pass'), value: passedCases },
    { color: theme.colorError, name: t('run.chart.fail'), value: failedCases },
  ];

  return (
    <DonutChart
      category="value"
      colors={[theme.colorSuccess, theme.colorError]}
      data={data}
      index="name"
      style={{ height: 200 }}
      variant="pie"
    />
  );
});

export default StatusDonut;
