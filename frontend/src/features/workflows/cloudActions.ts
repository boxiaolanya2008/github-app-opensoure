import { wsInvoke } from '@/protocol/client';
import type { CloudProject, CloudWorkflow, CloudWorkflowRun, DreamRun } from '@shared/domain/workflows';

function unwrap<T>(payload: unknown): T | null {
  if (typeof payload !== 'object' || payload === null) return payload as T;
  const record = payload as Record<string, unknown>;
  if ('item' in record && record.item && typeof record.item === 'object') return record.item as T;
  if ('data' in record && record.data && typeof record.data === 'object') return record.data as T;
  return payload as T;
}

function listed<T>(payload: unknown, keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (typeof payload !== 'object' || payload === null) return [];
  const record = payload as Record<string, unknown>;
  if (Array.isArray(record.items)) return record.items as T[];
  for (const key of keys) {
    if (Array.isArray(record[key])) return record[key] as T[];
  }
  return [];
}

export async function updateCloudProject(id: string, patch: Record<string, unknown>): Promise<CloudProject> {
  const payload = await wsInvoke('cloud_update_project', { id, ...patch });
  const item = unwrap<CloudProject>(payload);
  if (!item) throw new Error('The cloud project response was invalid.');
  return item;
}

export async function deleteCloudProject(id: string): Promise<void> {
  await wsInvoke('cloud_delete_project', { id });
}

export async function createCloudWorkflow(input: Record<string, unknown>): Promise<CloudWorkflow> {
  const payload = await wsInvoke('cloud_create_workflow', input);
  const item = unwrap<CloudWorkflow>(payload);
  if (!item) throw new Error('The cloud automation response was invalid.');
  return item;
}

export async function updateCloudWorkflow(id: string, patch: Record<string, unknown>): Promise<CloudWorkflow> {
  const payload = await wsInvoke('cloud_update_workflow', { id, ...patch });
  const item = unwrap<CloudWorkflow>(payload);
  if (!item) throw new Error('The cloud automation response was invalid.');
  return item;
}

export async function deleteCloudWorkflow(id: string): Promise<void> {
  await wsInvoke('cloud_delete_workflow', { id });
}

export async function listCloudWorkflowRuns(workflowId: string): Promise<CloudWorkflowRun[]> {
  const payload = await wsInvoke('cloud_list_workflow_runs', { workflow_id: workflowId });
  return listed<CloudWorkflowRun>(payload, ['runs']);
}

export async function cancelCloudWorkflowRun(runId: string): Promise<CloudWorkflowRun> {
  const payload = await wsInvoke('cloud_cancel_workflow_run', { run_id: runId });
  const item = unwrap<CloudWorkflowRun>(payload);
  if (!item) throw new Error('The cloud run response was invalid.');
  return item;
}

export async function deleteCloudWorkflowRun(runId: string): Promise<void> {
  await wsInvoke('cloud_delete_workflow_run', { run_id: runId });
}

export async function cancelDreamRun(runId: string): Promise<DreamRun> {
  const payload = await wsInvoke('cloud_cancel_dream', { run_id: runId });
  const item = unwrap<DreamRun>(payload);
  if (!item) throw new Error('The dreaming run response was invalid.');
  return item;
}

export async function updateCloudFactory(id: string, patch: { name?: string; description?: string; enabled?: boolean }): Promise<void> {
  await wsInvoke('cloud_update_factory', { id, ...patch });
}

export async function deleteCloudFactory(id: string): Promise<void> {
  await wsInvoke('cloud_delete_factory', { id });
}

export async function listFactoryRuns(factoryId: string): Promise<CloudWorkflowRun[]> {
  const payload = await wsInvoke('cloud_list_factory_runs', { factory_id: factoryId });
  return listed<CloudWorkflowRun>(payload, ['runs']);
}

export async function runCloudFactory(factoryId: string): Promise<CloudWorkflowRun> {
  const payload = await wsInvoke('cloud_run_factory', { factory_id: factoryId });
  const item = unwrap<CloudWorkflowRun>(payload);
  if (!item) throw new Error('The factory run response was invalid.');
  return item;
}

export async function stopCloudFactory(factoryId: string, runId?: string): Promise<void> {
  await wsInvoke('cloud_stop_factory', { factory_id: factoryId, run_id: runId });
}

export async function createTakeoffProject(input: Record<string, unknown>): Promise<unknown> {
  return unwrap(await wsInvoke('cloud_create_takeoff_project', input));
}

export async function updateTakeoffProject(id: string, patch: Record<string, unknown>): Promise<unknown> {
  return unwrap(await wsInvoke('cloud_update_takeoff_project', { id, ...patch }));
}

export async function setTakeoffAutomationEnabled(projectId: string, automationId: string, enabled: boolean): Promise<unknown> {
  return unwrap(await wsInvoke('cloud_update_takeoff_automation', { project_id: projectId, automation_id: automationId, enabled }));
}

export async function runTakeoffAutomation(projectId: string, automationId: string): Promise<CloudWorkflowRun> {
  const payload = await wsInvoke('cloud_run_takeoff_automation', { project_id: projectId, automation_id: automationId });
  const item = unwrap<CloudWorkflowRun>(payload);
  if (!item) throw new Error('The Takeoff run response was invalid.');
  return item;
}

export async function listTakeoffRuns(projectId?: string): Promise<CloudWorkflowRun[]> {
  const payload = await wsInvoke('cloud_list_takeoff_runs', projectId ? { project_id: projectId } : {});
  return listed<CloudWorkflowRun>(payload, ['runs']);
}
