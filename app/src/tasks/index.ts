// 任务注册表：后台新增任务类型只需在这里登记（代码任务），控制台自动出现
import { wmsInventoryExport } from "./wms-inventory-export.ts";
import type { TaskDefinition } from "./types.ts";

export const tasks: TaskDefinition[] = [wmsInventoryExport];

export function getTask(key: string): TaskDefinition | undefined {
  return tasks.find((t) => t.key === key);
}

export type { TaskDefinition };
