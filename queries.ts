import pool from '../config/database'

// User queries
export async function getUsers(params?: {
  page?: number
  limit?: number
  type?: string
  tier?: string
}) {
  const page = params?.page || 1
  const limit = params?.limit || 50
  const offset = (page - 1) * limit

  let query = `
    SELECT 
      u.id,
      u.name,
      u.email,
      u.type_id,
      u.tier,
      u.created_at,
      CASE WHEN u.id IS NOT NULL THEN 'active' ELSE 'inactive' END as status
    FROM users u
    WHERE 1=1
  `
  const values: any[] = []
  let paramCount = 1

  if (params?.type) {
    query += ` AND u.type_id = $${paramCount}`
    values.push(params.type)
    paramCount++
  }

  if (params?.tier) {
    query += ` AND u.tier = $${paramCount}`
    values.push(params.tier)
    paramCount++
  }

  query += ` ORDER BY u.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`
  values.push(limit, offset)

  const result = await pool.query(query, values)
  return result.rows
}

export async function getUserById(id: number) {
  const query = `
    SELECT 
      u.id,
      u.name,
      u.email,
      u.type_id,
      u.tier,
      u.created_at
    FROM users u
    WHERE u.id = $1
  `
  const result = await pool.query(query, [id])
  return result.rows[0] || null
}

export async function getUserByEmail(email: string) {
  const query = `
    SELECT 
      u.id,
      u.name,
      u.email,
      u.type_id,
      u.tier,
      u.password_hash,
      u.created_at
    FROM users u
    WHERE u.email = $1
  `
  const result = await pool.query(query, [email])
  return result.rows[0] || null
}

export async function createUser(data: {
  name: string
  email: string
  password_hash: string
  type_id: string
  tier: string
}) {
  const query = `
    INSERT INTO users (name, email, password_hash, type_id, tier)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id, name, email, type_id, tier, created_at
  `
  const result = await pool.query(query, [
    data.name,
    data.email.toLowerCase(),
    data.password_hash,
    data.type_id.toLowerCase(), // Convert to lowercase to match database constraint
    data.tier.toLowerCase(), // Convert to lowercase to match database constraint
  ])
  return result.rows[0]
}

export async function updateUserTypeAndTier(userId: number, typeId: string, tier: string) {
  const query = `
    UPDATE users
    SET type_id = $1, tier = $2, updated_at = CURRENT_TIMESTAMP
    WHERE id = $3
    RETURNING *
  `
  const result = await pool.query(query, [typeId, tier, userId])
  return result.rows[0]
}

export async function getLatestEdnaProfile(userId: number) {
  try {
    // Check if edna_profiles table exists and has the expected columns
    // If not, return null gracefully
    const query = `
      SELECT 
        core_type,
        subtype,
        confidence,
        completion_percentage
      FROM edna_profiles
      WHERE user_id = $1
      ORDER BY updated_at DESC
      LIMIT 1
    `
    const result = await pool.query(query, [userId])
    return result.rows[0] || null
  } catch (error: any) {
    // If table doesn't exist or columns don't exist, return null
    // Error code 42P01 = relation does not exist
    // Error code 42703 = column does not exist
    if (error.code === '42P01' || error.code === '42703') {
      console.log('EDNA profiles table or columns do not exist, returning null')
      return null
    }
    // Re-throw other errors
    throw error
  }
}

export async function getUserAssignments(userId: number) {
  // Get user's tier and EDNA type
  const userQuery = await pool.query(
    'SELECT tier, type_id FROM users WHERE id = $1',
    [userId]
  )
  
  if (userQuery.rows.length === 0) {
    return []
  }

  const { tier, type_id } = userQuery.rows[0]

  if (!tier || !type_id) {
    return []
  }

  // Find workbooks that match user's type and tier exactly
  // Workbooks are directly assigned by type_id and tier when uploaded
  // Use LOWER() to ensure case-insensitive matching
  const workbooksQuery = `
    SELECT 
      w.id as workbook_id,
      w.title,
      w.json_structure,
      w.type_id,
      w.tier
    FROM workbooks w
    WHERE LOWER(w.type_id) = LOWER($1)
      AND LOWER(w.tier) = LOWER($2)
      AND w.type_id IS NOT NULL
      AND w.tier IS NOT NULL
    ORDER BY w.created_at DESC
  `
  const result = await pool.query(workbooksQuery, [type_id, tier])
  return result.rows
}

export async function getUserWorkbookProgress(userId: number) {
  try {
    // Get instances with answer counts
    const query = `
      SELECT 
        wi.id as instance_id,
        wi.workbook_id,
        w.title,
        w.json_structure,
        wi.last_saved_at,
        wi.data,
        COALESCE(
          (
            SELECT COUNT(DISTINCT wa.field_key)::numeric
            FROM workbook_answers wa
            WHERE wa.instance_id = wi.id
              AND wa.value IS NOT NULL
              AND wa.value::text != 'null'
              AND wa.value::text != '""'
              AND wa.value::text != '[]'
              AND wa.value::text != 'false'
              AND LENGTH(TRIM(wa.value::text)) > 0
          ),
          0
        ) as answered_fields
      FROM workbook_instances wi
      INNER JOIN workbooks w ON wi.workbook_id = w.id
      WHERE wi.user_id = $1
      ORDER BY wi.last_saved_at DESC NULLS LAST
    `
    const result = await pool.query(query, [userId])
    
    // Calculate progress percentage for each workbook
    return result.rows.map((row: any) => {
      // Check if workbook is marked as complete in the instance data
      let isComplete = false
      try {
        if (row.data && typeof row.data === 'object' && row.data.completed === true) {
          isComplete = true
        }
      } catch (e) {
        // Ignore parsing errors
      }
      
      let totalFields = 0
      const answeredFields = parseFloat(row.answered_fields) || 0
      
      // Count total interactive fields from workbook structure
      if (row.json_structure && typeof row.json_structure === 'object') {
        try {
          const structure = row.json_structure
          if (structure.pages && Array.isArray(structure.pages)) {
            structure.pages.forEach((page: any) => {
              if (page.sections && Array.isArray(page.sections)) {
                page.sections.forEach((section: any) => {
                  if (section.content && Array.isArray(section.content)) {
                    section.content.forEach((field: any) => {
                      if (field.type === 'input' || field.type === 'textarea' || field.type === 'radio') {
                        totalFields++
                      }
                    })
                  }
                })
              }
            })
          }
        } catch (e) {
          console.warn('Error parsing workbook structure for progress:', e)
        }
      }
      
      let progress = 0
      if (isComplete) {
        // If marked as complete, always show 100%
        progress = 100
      } else if (totalFields > 0) {
        progress = Math.round((answeredFields / totalFields) * 100)
        // If all fields are answered, show 100% (even if not explicitly marked complete)
        if (answeredFields >= totalFields && totalFields > 0) {
          progress = 100
        }
      } else if (answeredFields > 0) {
        progress = 1 // If we have answers but can't count total, show at least 1%
      }
      
      // Format last_saved_at - return null if invalid or uninitialized
      let lastSavedAt = row.last_saved_at
      if (lastSavedAt) {
        try {
          const date = new Date(lastSavedAt)
          // Check if date is valid and not the default uninitialized date (1970-01-01)
          if (isNaN(date.getTime()) || date.getFullYear() === 1970) {
            lastSavedAt = null
          }
        } catch (e) {
          lastSavedAt = null
        }
      }
      
      return {
        instance_id: row.instance_id,
        workbook_id: row.workbook_id,
        title: row.title,
        progress: Math.min(progress, 100), // Cap at 100%
        last_saved_at: lastSavedAt,
        completed: isComplete,
      }
    })
  } catch (error: any) {
    // If workbook_answers table doesn't exist, fall back to old method
    if (error.code === '42P01') {
      console.log('workbook_answers table does not exist, using fallback progress calculation...')
      const fallbackQuery = `
        SELECT 
          wi.id as instance_id,
          wi.workbook_id,
          w.title,
          wi.data,
          wi.last_saved_at,
          CASE 
            WHEN wi.data IS NOT NULL THEN 
              COALESCE((wi.data->>'completion_percentage')::numeric, 0)
            ELSE 0
          END as progress
        FROM workbook_instances wi
        JOIN workbooks w ON wi.workbook_id = w.id
        WHERE wi.user_id = $1
        ORDER BY wi.last_saved_at DESC
      `
      const result = await pool.query(fallbackQuery, [userId])
      return result.rows.map((row: any) => ({
        instance_id: row.instance_id,
        workbook_id: row.workbook_id,
        title: row.title,
        progress: row.progress || 0,
        last_saved_at: row.last_saved_at,
      }))
    }
    throw error
  }
}

// Workbook queries
export async function getWorkbooks() {
  const query = `
    SELECT 
      id,
      title,
      type_id,
      tier,
      created_at,
      json_structure
    FROM workbooks
    ORDER BY created_at DESC
  `
  const result = await pool.query(query)
  return result.rows
}

export async function getWorkbookById(id: string) {
  const query = `
    SELECT 
      id,
      title,
      type_id,
      tier,
      json_structure,
      original_filename,
      file_type,
      created_at
    FROM workbooks
    WHERE id = $1
  `
  const result = await pool.query(query, [id])
  return result.rows[0] || null
}

export async function createWorkbook(data: {
  id: string
  title: string
  json_structure: any
  original_filename: string
  file_type: string
  type_id?: string
  tier?: string
  created_by?: string
}) {
  const query = `
    INSERT INTO workbooks (
      id, title, json_structure, original_filename, 
      file_type, type_id, tier, created_by
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING *
  `
  // Truncate file_type to 50 characters to match database VARCHAR(50) constraint
  const truncatedFileType = data.file_type ? data.file_type.substring(0, 50) : null
  
  const values = [
    data.id,
    data.title,
    JSON.stringify(data.json_structure),
    data.original_filename,
    truncatedFileType,
    data.type_id || null,
    data.tier || null,
    data.created_by || null,
  ]
  const result = await pool.query(query, values)
  return result.rows[0]
}

export async function deleteWorkbook(id: string) {
  // Delete in order: answers -> instances -> assignments -> workbook
  // This handles cascading deletes properly
  // Note: Some tables may not exist, so we wrap in try-catch
  
  // First, delete all answers associated with instances of this workbook (if table exists)
  try {
    await pool.query(`
      DELETE FROM workbook_answers
      WHERE instance_id IN (
        SELECT id FROM workbook_instances WHERE workbook_id = $1
      )
    `, [id])
  } catch (error: any) {
    // Table might not exist (42P01 = relation does not exist), which is okay - just continue
    if (error.code === '42P01') {
      console.log('workbook_answers table does not exist, skipping...')
    } else {
      // Re-throw if it's a different error
      throw error
    }
  }
  
  // Delete all instances of this workbook
  try {
    await pool.query(`
      DELETE FROM workbook_instances WHERE workbook_id = $1
    `, [id])
  } catch (error: any) {
    // If instances table doesn't exist, log but continue
    if (error.code === '42P01') {
      console.log('workbook_instances table does not exist, skipping...')
    } else {
      // Re-throw if it's a different error
      throw error
    }
  }
  
  // Delete all assignments for this workbook (if table exists)
  try {
    await pool.query(`
      DELETE FROM workbook_assignments WHERE workbook_id = $1
    `, [id])
  } catch (error: any) {
    // Table might not exist, which is okay - just log and continue
    if (error.code === '42P01') {
      console.log('workbook_assignments table does not exist, skipping...')
    } else {
      throw error
    }
  }
  
  // Finally, delete the workbook itself
  const result = await pool.query(`
    DELETE FROM workbooks WHERE id = $1 RETURNING *
  `, [id])
  
  return result.rows[0] || null
}

// Workbook Groups
export async function getWorkbookGroups() {
  const query = `
    SELECT 
      id,
      slug,
      title,
      description
    FROM workbook_groups
    ORDER BY title
  `
  const result = await pool.query(query)
  return result.rows
}

export async function createWorkbookGroup(data: {
  id: string
  slug: string
  title: string
  description?: string
}) {
  const query = `
    INSERT INTO workbook_groups (id, slug, title, description)
    VALUES ($1, $2, $3, $4)
    RETURNING *
  `
  const values = [data.id, data.slug, data.title, data.description || null]
  const result = await pool.query(query, values)
  return result.rows[0]
}

export async function attachWorkbookToGroup(workbookId: string, groupId: string) {
  const query = `
    UPDATE workbooks
    SET group_id = $1
    WHERE id = $2
    RETURNING *
  `
  const result = await pool.query(query, [groupId, workbookId])
  return result.rows[0]
}

// Workbook Assignments
export async function getWorkbookAssignments() {
  const query = `
    SELECT 
      wa.workbook_group_id,
      wa.workbook_id,
      wa.edna_type,
      wa.min_tier,
      w.title as workbook_title,
      wg.title as group_title
    FROM workbook_assignments wa
    LEFT JOIN workbooks w ON wa.workbook_id = w.id
    LEFT JOIN workbook_groups wg ON wa.workbook_group_id = wg.id
    ORDER BY wg.title, wa.edna_type, wa.min_tier
  `
  const result = await pool.query(query)
  return result.rows
}

export async function createWorkbookAssignment(data: {
  workbookId: string
  ednaTypes: string[]
  tiers: string[]
  workbookGroupId?: string
}) {
  const assignments = []
  
  for (const ednaType of data.ednaTypes) {
    for (const tier of data.tiers) {
      // Get tier rank
      const tierRankResult = await pool.query(
        'SELECT tier FROM tier_rank WHERE tier = $1',
        [tier]
      )
      
      if (tierRankResult.rows.length === 0) {
        continue
      }

      const insertQuery = `
        INSERT INTO workbook_assignments (
          workbook_group_id, workbook_id, edna_type, min_tier
        )
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (workbook_group_id, edna_type, min_tier) 
        DO UPDATE SET workbook_id = EXCLUDED.workbook_id
        RETURNING *
      `
      
      const result = await pool.query(insertQuery, [
        data.workbookGroupId || null,
        data.workbookId,
        ednaType,
        tier,
      ])
      
      assignments.push(result.rows[0])
    }
  }
  
  return assignments
}

// Workbook Instances
export async function getWorkbookInstance(instanceId: string) {
  const query = `
    SELECT 
      wi.*,
      w.title as workbook_title,
      w.json_structure
    FROM workbook_instances wi
    JOIN workbooks w ON wi.workbook_id = w.id
    WHERE wi.id = $1
  `
  const result = await pool.query(query, [instanceId])
  return result.rows[0] || null
}

export async function getOrCreateWorkbookInstance(userId: number, workbookId: string) {
  // Try to get existing instance with workbook info
  const existingQuery = `
    SELECT 
      wi.*,
      w.title as workbook_title,
      w.json_structure
    FROM workbook_instances wi
    JOIN workbooks w ON wi.workbook_id = w.id
    WHERE wi.user_id = $1 AND wi.workbook_id = $2
    LIMIT 1
  `
  const existing = await pool.query(existingQuery, [userId, workbookId])
  
  if (existing.rows.length > 0) {
    return existing.rows[0]
  }

  // Create new instance (don't set last_saved_at initially - it will be set when user first interacts)
  const { v4: uuidv4 } = require('uuid')
  const instanceId = uuidv4()
  const insertQuery = `
    INSERT INTO workbook_instances (id, user_id, workbook_id, data, last_saved_at)
    VALUES ($1, $2, $3, '{}'::jsonb, NULL)
    RETURNING *
  `
  const instanceResult = await pool.query(insertQuery, [instanceId, userId, workbookId])
  
  // Get workbook info to include in response
  const workbook = await getWorkbookById(workbookId)
  
  return {
    ...instanceResult.rows[0],
    workbook_title: workbook?.title,
    json_structure: workbook?.json_structure,
  }
}

export async function saveWorkbookInstance(instanceId: string, data: any) {
  const query = `
    UPDATE workbook_instances
    SET data = $1, last_saved_at = CURRENT_TIMESTAMP
    WHERE id = $2
    RETURNING *
  `
  const result = await pool.query(query, [JSON.stringify(data), instanceId])
  return result.rows[0]
}

export async function upsertWorkbookAnswer(data: {
  instanceId: string
  fieldKey: string
  value: any
}) {
  try {
    const query = `
      INSERT INTO workbook_answers (instance_id, field_key, value)
      VALUES ($1, $2, $3)
      ON CONFLICT (instance_id, field_key)
      DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
      RETURNING *
    `
    const result = await pool.query(query, [
      data.instanceId,
      data.fieldKey,
      JSON.stringify(data.value),
    ])
    
    // Update the instance's last_saved_at timestamp
    try {
      await pool.query(
        'UPDATE workbook_instances SET last_saved_at = CURRENT_TIMESTAMP WHERE id = $1',
        [data.instanceId]
      )
    } catch (updateError: any) {
      // Log but don't fail if instance update fails
      console.warn('Failed to update instance last_saved_at:', updateError.message)
    }
    
    return result.rows[0]
  } catch (error: any) {
    // If table doesn't exist, just return success (for development)
    if (error.code === '42P01') {
      console.log('workbook_answers table does not exist, skipping...')
      return { instance_id: data.instanceId, field_key: data.fieldKey, value: data.value }
    }
    throw error
  }
}

export async function getWorkbookAnswers(instanceId: string) {
  try {
    const query = `
      SELECT field_key, value, updated_at
      FROM workbook_answers
      WHERE instance_id = $1
      ORDER BY updated_at DESC
    `
    const result = await pool.query(query, [instanceId])
    return result.rows
  } catch (error: any) {
    // If table doesn't exist, return empty array
    if (error.code === '42P01') {
      console.log('workbook_answers table does not exist, returning empty array...')
      return []
    }
    throw error
  }
}

export async function markWorkbookInstanceComplete(instanceId: string) {
  try {
    // Update the instance to mark it as complete
    // Store completion status in the data field as JSONB
    const query = `
      UPDATE workbook_instances
      SET 
        data = COALESCE(data, '{}'::jsonb) || '{"completed": true, "completed_at": $1, "completion_percentage": 100}'::jsonb,
        last_saved_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
    `
    const result = await pool.query(query, [new Date().toISOString(), instanceId])
    return result.rows[0]
  } catch (error: any) {
    console.error('Error marking workbook instance as complete:', error)
    throw error
  }
}

export async function getUsersWithProgress() {
  try {
    // Optimized single query to get all users with their workbook progress
    // This avoids N+1 query problem by fetching everything in one query
    const query = `
      WITH user_workbooks AS (
        SELECT 
          wi.user_id,
          wi.id as instance_id,
          wi.workbook_id,
          w.title,
          wi.last_saved_at,
          wi.data,
          CASE 
            WHEN wi.data IS NOT NULL AND (wi.data->>'completed')::boolean = true THEN 100
            ELSE COALESCE(
              (
                SELECT 
                  CASE 
                    WHEN COUNT(*) > 0 THEN
                      ROUND(
                        (COUNT(DISTINCT wa.field_key)::numeric / 
                         NULLIF(
                           (
                             SELECT COUNT(*)::numeric
                             FROM jsonb_array_elements(w.json_structure->'pages') AS page
                             CROSS JOIN jsonb_array_elements(page->'sections') AS section
                             CROSS JOIN jsonb_array_elements(section->'content') AS field
                             WHERE field->>'type' IN ('input', 'textarea', 'radio')
                           ),
                           0
                         )
                        ) * 100
                      )
                    ELSE 0
                  END
                FROM workbook_answers wa
                WHERE wa.instance_id = wi.id
                  AND wa.value IS NOT NULL
                  AND wa.value::text != 'null'
                  AND wa.value::text != '""'
                  AND wa.value::text != '[]'
                  AND wa.value::text != 'false'
                  AND LENGTH(TRIM(wa.value::text)) > 0
              ),
              0
            )
          END as progress
        FROM workbook_instances wi
        JOIN workbooks w ON wi.workbook_id = w.id
      ),
      user_summary AS (
        SELECT 
          u.id,
          u.name,
          u.email,
          u.type_id,
          u.tier,
          u.created_at,
          COUNT(DISTINCT uw.instance_id) as total_workbooks,
          COUNT(DISTINCT CASE WHEN uw.last_saved_at IS NOT NULL THEN uw.instance_id END) as started_workbooks,
          COALESCE(AVG(uw.progress), 0)::integer as avg_progress
        FROM users u
        INNER JOIN user_workbooks uw ON uw.user_id = u.id
        GROUP BY u.id, u.name, u.email, u.type_id, u.tier, u.created_at
      )
      SELECT 
        us.*,
        json_agg(
          json_build_object(
            'instance_id', uw.instance_id,
            'workbook_id', uw.workbook_id,
            'title', uw.title,
            'progress', uw.progress,
            'last_saved_at', uw.last_saved_at,
            'completed', COALESCE((uw.data->>'completed')::boolean, false)
          ) ORDER BY uw.last_saved_at DESC NULLS LAST
        ) as workbooks
      FROM user_summary us
      JOIN user_workbooks uw ON uw.user_id = us.id
      GROUP BY us.id, us.name, us.email, us.type_id, us.tier, us.created_at, us.total_workbooks, us.started_workbooks, us.avg_progress
      ORDER BY us.created_at DESC
    `
    const result = await pool.query(query)
    
    // Process results and format dates
    const usersWithDetails = result.rows.map((row: any) => {
      const workbooks = (row.workbooks || []).map((wb: any) => {
        let lastSavedAt = wb.last_saved_at
        if (lastSavedAt) {
          try {
            const date = new Date(lastSavedAt)
            if (isNaN(date.getTime()) || date.getFullYear() === 1970) {
              lastSavedAt = null
            }
          } catch (e) {
            lastSavedAt = null
          }
        }
        return {
          ...wb,
          last_saved_at: lastSavedAt,
          progress: Math.min(wb.progress || 0, 100),
        }
      })
      
      return {
        id: row.id,
        name: row.name,
        email: row.email,
        type_id: row.type_id,
        tier: row.tier,
        created_at: row.created_at,
        total_workbooks: parseInt(row.total_workbooks) || 0,
        started_workbooks: parseInt(row.started_workbooks) || 0,
        avg_progress: Math.min(parseInt(row.avg_progress) || 0, 100),
        workbooks,
      }
    })
    
    return usersWithDetails
  } catch (error: any) {
    console.error('Error fetching users with progress:', error)
    // Fallback to simple user list if query fails
    try {
      const users = await getUsers()
      const userArray = Array.isArray(users) ? users : (users as any)?.users || []
      // For each user, get their progress
      return await Promise.all(
        userArray.map(async (user: any) => {
          try {
            const workbookProgress = await getUserWorkbookProgress(user.id)
            const totalWorkbooks = workbookProgress.length
            const startedWorkbooks = workbookProgress.filter((wb: any) => wb.last_saved_at).length
            const avgProgress = totalWorkbooks > 0
              ? Math.round(
                  workbookProgress.reduce((sum: number, wb: any) => sum + (wb.progress || 0), 0) /
                  totalWorkbooks
                )
              : 0
            
            return {
              ...user,
              total_workbooks: totalWorkbooks,
              started_workbooks: startedWorkbooks,
              avg_progress: avgProgress,
              workbooks: workbookProgress,
            }
          } catch (e) {
            return {
              ...user,
              total_workbooks: 0,
              started_workbooks: 0,
              avg_progress: 0,
              workbooks: [],
            }
          }
        })
      )
    } catch (fallbackError) {
      console.error('Fallback also failed:', fallbackError)
      return []
    }
  }
}

