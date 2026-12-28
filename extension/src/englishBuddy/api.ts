export type Secret = { clientSecret: string; model: string; expiresAt: number }
export type Login = { uid: string; getIdToken: (refresh?: boolean) => Promise<string> }

export function valid(secret?: Secret): secret is Secret {
  return typeof secret?.clientSecret === 'string' && /^ek_\S+$/.test(secret.clientSecret) &&
    typeof secret.model === 'string' && !!secret.model.trim() &&
    Number.isSafeInteger(secret.expiresAt) && secret.expiresAt * 1000 > Date.now() + 3000
}

export async function mint(user: Login, current: () => boolean, signal: AbortSignal): Promise<Secret> {
  function check() {
    signal.throwIfAborted()
    if (!current()) throw Error('login')
  }
  for (const refresh of [false, true]) {
    check()
    const token = await user.getIdToken(refresh).catch(error => {
      check()
      if (/user-disabled|user-token-expired|invalid-user-token|requires-recent-login/.test(String(error))) throw Error('login')
      throw Error('network')
    })
    check()
    if (!token) throw Error('login')
    const response = await fetch(__API__ + '/api/openai/english-buddy-session', {
      method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1 }),
    })
    check()
    if (response.status === 401 && !refresh) continue
    if (response.status === 401) throw Error('login')
    if (response.status === 403) throw Error('denied')
    if (response.status === 429) throw Error('limit')
    if (response.status === 503) throw Error('disabled')
    if (response.status === 502) throw Error('model')
    if (!response.ok) throw Error('network')
    const secret = await response.json()
    check()
    if (!valid(secret)) throw Error('expired')
    return { clientSecret: secret.clientSecret, model: secret.model, expiresAt: secret.expiresAt }
  }
  throw Error('login')
}
