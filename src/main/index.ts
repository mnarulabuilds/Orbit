import { app } from 'electron'
import { startOrbit } from './app'

startOrbit().catch((error: unknown) => {
  console.error('Orbit failed to start:', error)
  app.quit()
})
