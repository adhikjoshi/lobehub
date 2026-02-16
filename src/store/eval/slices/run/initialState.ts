import type {
  AgentEvalRunDetail,
  AgentEvalRunListItem,
  AgentEvalRunResults,
} from '@lobechat/types';

export interface RunSliceState {
  isCreatingRun: boolean;
  isLoadingRuns: boolean;
  loadingRunDetailIds: string[];
  loadingRunResultIds: string[];
  runDetailMap: Record<string, AgentEvalRunDetail>;
  runList: AgentEvalRunListItem[];
  runResultsMap: Record<string, AgentEvalRunResults>;
}

export const runInitialState: RunSliceState = {
  isCreatingRun: false,
  isLoadingRuns: true,
  loadingRunDetailIds: [],
  loadingRunResultIds: [],
  runDetailMap: {},
  runList: [],
  runResultsMap: {},
};
