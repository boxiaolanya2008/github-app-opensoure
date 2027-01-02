export type ConversationRole = 'user' | 'assistant' | 'tool' | 'system';

export type ConversationMessageKind =
  | 'text'
  | 'tool_call'
  | 'tool_result'
  | 'thought'
  | 'reasoning'
  | 'model_change'
  | 'plan'
  | 'system'
  | 'warning'
  | 'error'
  | (string & {});

export type ConversationToolPhase =
  | 'pending'
  | 'running'
  | 'complete'
  | 'failed'
  | 'cancelled'
  | 'denied'
  | 'interrupted'
  | (string & {});

export interface ConversationAttachment {
  id?: string;
  name?: string;
  filename?: string;
  path?: string;
  mimeType?: string;
  mime?: string;
  dataUrl?: string;
  size?: number;
  url?: string;
  thumbnail?: string;
  kind?: string;
}

export interface ConversationResource {
  type?: string;
  resource?: string;
  uri?: string;
  title?: string;
  result?: unknown;
}

export interface ConversationPlanItem {
  id?: string;
  content?: string;
  title?: string;
  status?: string;
  activeForm?: string;
  priority?: string;
}

export interface ConversationTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
}

export interface ConversationMessage {
  id: string;
  role: ConversationRole;
  content: string;
  kind?: ConversationMessageKind;
  toolName?: string;
  toolCallId?: string;
  arguments?: unknown;
  partialArguments?: string;
  streaming?: boolean;
  outputDelta?: string;
  result?: unknown;
  success?: boolean;
  status?: string;
  modelId?: string;
  sessionId?: string;
  createdAt?: string;
  durationMs?: number;
  thoughtMs?: number;
  startedAt?: string;
  completedAt?: string;
  toolCallCount?: number;
  attachments?: ConversationAttachment[];
  resources?: ConversationResource[];
  isThought?: boolean;
  isReasoning?: boolean;
  reasoningText?: string;
  reasoningEffort?: string;
  usage?: ConversationTokenUsage;
  phase?: string;
  toolPhase?: ConversationToolPhase;
  progress?: string;
  exitCode?: number;
  output?: string;
  error?: string;
  isError?: boolean;
  planItems?: ConversationPlanItem[];
  parentToolCallId?: string;
  turnId?: string;
  requestId?: string;
  ephemeral?: boolean;
}

export interface ConversationSessionSummary {
  id: string;
  title?: string;
  cwd?: string;
  workspaceId?: string;
  repositoryId?: string;
  model?: string;
  modelName?: string;
  agentName?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ConversationSessionEvent {
  id?: string;
  type: string;
  source_type?: string;
  timestamp?: string;
  kind?: string;
  ephemeral?: boolean;
  data?: Record<string, unknown>;
}

export interface ConversationEventEnvelope {
  type: 'session_event';
  session_id: string;
  event?: ConversationSessionEvent;
  [key: string]: unknown;
}

export interface ToolCardProps {
  message: ConversationMessage;
  className?: string;
}
