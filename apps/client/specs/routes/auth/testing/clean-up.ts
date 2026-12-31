// Deletes the smoke's account with the session it left in SESSION_FILE. CI runs
// it as the last step however the smoke ended, even cancelled. After a smoke
// that passed, the account is already gone and the API answers 401.
// Any other trouble is a warning: it says nothing about the build.
import { existsSync, readFileSync } from 'node:fs'
import { WIRE_HEADER, WIRE_VERSION } from '@thoross/fm-squad-planner-shared'
import { SESSION_FILE } from './smoke-session.ts'

if (existsSync(SESSION_FILE)) {
  try {
    const { status } = await fetch('https://api.staging.fmsquad.app/v1/account', {
      method: 'DELETE',
      headers: {
        Authorization: readFileSync(SESSION_FILE, 'utf8'),
        'Content-Type': 'application/json',
        [WIRE_HEADER]: String(WIRE_VERSION),
      },
      body: JSON.stringify({ confirm: 'delete-account' }),
    })
    const gone = status === 204 || status === 401
    console.log(`${gone ? '' : '::warning::'}Deleting the test account answered ${status}.`)
  } catch (error) {
    console.log(`::warning::Couldn't delete the test account: ${String(error)}`)
  }
} else {
  console.log('No session to delete an account with.')
}
