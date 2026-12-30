// Reads what Kinde mails a test user, through Resend's Receiving API (server
// ADR 0017). https://resend.com/docs/api-reference/emails/list-received-emails
const API = 'https://api.resend.com/emails/receiving'
const POLL_MS = 3_000
const LIMIT_MS = 90_000

type Mail = { subject: string; text: string | null; html: string | null }

/** The six-digit code in a mail, or `null`. Tags and styles go first: a colour can be six digits. */
export const codeIn = ({ subject, text, html }: Mail): string | null => {
  const body = text || (html ?? '').replace(/<style[\s\S]*?<\/style>|<[^>]*>/gi, ' ')
  return /(?<![\w#])\d{6}(?!\w)/.exec(`${subject}\n${body}`)?.[0] ?? null
}

/** `nextCode` waits for a code from a mail it hasn't read yet. */
export const openMailbox = (address: string, key: string) => {
  const readIds = new Set<string>()
  const get = async (path: string) => {
    const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${key}` } })
    if (!response.ok) {
      throw new Error(`Resend answered ${response.status}: ${await response.text()}`)
    }
    return response.json()
  }

  const nextCode = async (): Promise<string> => {
    const giveUpAt = Date.now() + LIMIT_MS
    while (Date.now() < giveUpAt) {
      const { data } = (await get(`?to=${encodeURIComponent(address)}`)) as {
        data: { id: string }[]
      }
      for (const { id } of data.filter((mail) => !readIds.has(mail.id))) {
        readIds.add(id)
        const code = codeIn((await get(`/${id}`)) as Mail)
        if (code !== null) {
          return code
        }
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    }
    throw new Error(`No code reached ${address} in ${LIMIT_MS / 1000}s.`)
  }

  return { nextCode }
}
