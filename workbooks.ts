import { Router, Request, Response } from 'express'
import {
  getUserAssignments,
  getOrCreateWorkbookInstance,
  saveWorkbookInstance,
  getWorkbookInstance,
  getUserWorkbookProgress,
  upsertWorkbookAnswer,
  getWorkbookAnswers,
  markWorkbookInstanceComplete,
} from '../../db/queries'

const router = Router()

// Middleware to get user ID from cookies
function getUserFromCookies(req: Request): number | null {
  const userId = req.cookies?.userId
  return userId ? parseInt(userId) : null
}

// Get user's assigned workbooks
router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const workbooks = await getUserAssignments(userId)
    res.json({ workbooks })
  } catch (error: any) {
    console.error('Error fetching user workbooks:', error)
    res.status(500).json({ message: 'Failed to fetch workbooks', error: error.message })
  }
})

// Get user's workbook progress
router.get('/progress', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const progress = await getUserWorkbookProgress(userId)
    res.json({ progress })
  } catch (error: any) {
    console.error('Error fetching progress:', error)
    res.status(500).json({ message: 'Failed to fetch progress', error: error.message })
  }
})

// Get or create workbook instance
router.get('/:workbookId/instance', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const { workbookId } = req.params
    const instance = await getOrCreateWorkbookInstance(userId, workbookId)
    res.json({ instance })
  } catch (error: any) {
    console.error('Error getting workbook instance:', error)
    res.status(500).json({ message: 'Failed to get workbook instance', error: error.message })
  }
})

// Get workbook instance by instance ID
router.get('/instance/:instanceId', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const { instanceId } = req.params
    const instance = await getWorkbookInstance(instanceId)

    if (!instance) {
      return res.status(404).json({ message: 'Workbook instance not found' })
    }

    // Verify the instance belongs to the user
    if (instance.user_id !== userId) {
      return res.status(403).json({ message: 'Access denied' })
    }

    res.json({ instance })
  } catch (error: any) {
    console.error('Error fetching workbook instance:', error)
    res.status(500).json({ message: 'Failed to fetch workbook instance', error: error.message })
  }
})

// Save workbook data
router.post('/instance/:instanceId/save', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const { instanceId } = req.params
    const { data } = req.body

    if (!data) {
      return res.status(400).json({ message: 'Data is required' })
    }

    // Verify instance belongs to user
    const instance = await getWorkbookInstance(instanceId)
    if (!instance) {
      return res.status(404).json({ message: 'Workbook instance not found' })
    }

    if (instance.user_id !== userId) {
      return res.status(403).json({ message: 'Access denied' })
    }

    // Calculate completion percentage if not provided
    const workbookData = {
      ...data,
      completion_percentage: data.completion_percentage || calculateCompletion(data),
      last_updated: new Date().toISOString(),
    }

    const saved = await saveWorkbookInstance(instanceId, workbookData)
    res.json({
      message: 'Workbook saved successfully',
      instance: saved,
    })
  } catch (error: any) {
    console.error('Error saving workbook:', error)
    res.status(500).json({ message: 'Failed to save workbook', error: error.message })
  }
})

// Save individual workbook answer
router.post('/instances/:instanceId/answers', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const { instanceId } = req.params
    const { fieldKey, value } = req.body

    if (!fieldKey) {
      return res.status(400).json({ message: 'fieldKey is required' })
    }

    // Verify instance belongs to user
    const instance = await getWorkbookInstance(instanceId)
    if (!instance) {
      return res.status(404).json({ message: 'Workbook instance not found' })
    }

    if (instance.user_id !== userId) {
      return res.status(403).json({ message: 'Access denied' })
    }

    // Save the answer
    await upsertWorkbookAnswer({
      instanceId,
      fieldKey,
      value,
    })

    res.json({
      message: 'Answer saved successfully',
    })
  } catch (error: any) {
    console.error('Error saving answer:', error)
    res.status(500).json({ message: 'Failed to save answer', error: error.message })
  }
})

// Get workbook answers
router.get('/instances/:instanceId/answers', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const { instanceId } = req.params

    // Verify instance belongs to user
    const instance = await getWorkbookInstance(instanceId)
    if (!instance) {
      return res.status(404).json({ message: 'Workbook instance not found' })
    }

    if (instance.user_id !== userId) {
      return res.status(403).json({ message: 'Access denied' })
    }

    // Get answers
    const answers = await getWorkbookAnswers(instanceId)

    res.json({
      answers,
    })
  } catch (error: any) {
    console.error('Error fetching answers:', error)
    res.status(500).json({ message: 'Failed to fetch answers', error: error.message })
  }
})

// Mark workbook as complete
router.post('/instances/:instanceId/complete', async (req: Request, res: Response) => {
  try {
    const userId = getUserFromCookies(req)
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' })
    }

    const { instanceId } = req.params

    // Verify instance belongs to user
    const instance = await getWorkbookInstance(instanceId)
    if (!instance) {
      return res.status(404).json({ message: 'Workbook instance not found' })
    }

    if (instance.user_id !== userId) {
      return res.status(403).json({ message: 'Access denied' })
    }

    // Mark as complete by updating the instance
    await markWorkbookInstanceComplete(instanceId)

    res.json({
      message: 'Workbook marked as complete',
    })
  } catch (error: any) {
    console.error('Error marking workbook as complete:', error)
    res.status(500).json({ message: 'Failed to mark workbook as complete', error: error.message })
  }
})

// Helper function to calculate completion percentage
function calculateCompletion(data: any): number {
  if (!data || typeof data !== 'object') return 0
  
  const fields = Object.keys(data).filter(key => key !== 'completion_percentage' && key !== 'last_updated')
  if (fields.length === 0) return 0
  
  const filledFields = fields.filter(key => {
    const value = data[key]
    return value !== null && value !== undefined && value !== ''
  })
  
  return Math.round((filledFields.length / fields.length) * 100)
}

export default router


