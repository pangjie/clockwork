// 任务类型定义：新增任务 = 在 src/tasks/ 加一个模块并注册到 index.ts（后台添加，前端只负责配置与运行）
import type { RunContext } from "../run-context.ts";
import type { ScheduleConfig } from "../types.ts";

export interface TaskDefinition {
  /** 唯一 key，同时写入 workflows.recipe */
  key: string;
  /** 控制台显示名 */
  name: string;
  /** 首次注册时的默认定时规则（时区缺省用 config.timezone） */
  defaultSchedule: ScheduleConfig;
  /** 任务实现 */
  run(ctx: RunContext): Promise<void>;
}
