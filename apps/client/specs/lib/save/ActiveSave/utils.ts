import { created, onLocal } from '../testing/activeSaveFixtures'

export const getTabs = async () => {
  const { bundle, name } = await created()
  const tabA = onLocal(name).save
  const tabB = onLocal(name).save
  return { tabA, tabB, bundle, name }
}
