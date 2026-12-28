import type { Secret } from './api'

export type AccountAction = 'account' | 'login' | 'logout' | 'retryClear'
export type AccountReply = { account: string } | { error: string }
export type IssueReply = { secret: Secret } | { error: string }

export function authFailure(change: chrome.storage.StorageChange) {
  const value = change.newValue
  if (!value || typeof value !== 'object' || !('reason' in value)) return
  if (value.reason === 'login' || value.reason === 'persistence') return value.reason
}

export async function accountAction(op: AccountAction): Promise<string> {
  const reply: AccountReply = await chrome.runtime.sendMessage({ op })
  if ('error' in reply) throw Error(reply.error)
  return reply.account
}

export async function requestSecret(id: string): Promise<Secret> {
  const reply: IssueReply = await chrome.runtime.sendMessage({ op: 'mint', id })
  if ('error' in reply) throw Error(reply.error)
  return reply.secret
}
