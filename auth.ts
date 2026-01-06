import { Router, Request, Response } from 'express'
import { getUserByEmail, createUser } from '../../db/queries'
import bcrypt from 'bcryptjs'

const router = Router()

router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' })
    }

    // Get user from database
    const user = await getUserByEmail(email)

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' })
    }

    // Verify password (if password_hash exists)
    if (user.password_hash) {
      const isValid = await bcrypt.compare(password, user.password_hash)
      if (!isValid) {
        return res.status(401).json({ message: 'Invalid email or password' })
      }
    } else {
      // For development: if no password hash, accept any password
      console.log('⚠️  User has no password hash - accepting any password for development')
    }

    // Generate simple session token
    const sessionToken = `user-session-${Date.now()}-${Math.random().toString(36).substring(7)}`

    // Set HTTP-only cookies
    res.cookie('userToken', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    })

    res.cookie('userId', user.id.toString(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    })

    return res.json({
      message: 'Login successful',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        type_id: user.type_id,
        tier: user.tier,
      },
      token: sessionToken,
    })
  } catch (error: any) {
    console.error('User login error:', error)
    return res.status(500).json({
      message: error.message || 'Login failed',
    })
  }
})

router.post('/signup', async (req: Request, res: Response) => {
  try {
    const { name, email, password, type_id, tier } = req.body

    if (!name || !email || !password || !type_id || !tier) {
      return res.status(400).json({ 
        message: 'Name, email, password, type_id, and tier are required' 
      })
    }

    // Validate type_id
    const validTypes = ['Alchemist', 'Architect', 'Mixed']
    if (!validTypes.includes(type_id)) {
      return res.status(400).json({ 
        message: 'Invalid type_id. Must be one of: Alchemist, Architect, Mixed' 
      })
    }

    // Validate tier
    const validTiers = ['free', 'basic', 'standard', 'pro', 'elite']
    if (!validTiers.includes(tier.toLowerCase())) {
      return res.status(400).json({ 
        message: 'Invalid tier. Must be one of: free, basic, standard, pro, elite' 
      })
    }

    // Check if user already exists
    const existingUser = await getUserByEmail(email)
    if (existingUser) {
      return res.status(409).json({ message: 'User with this email already exists' })
    }

    // Hash password
    const saltRounds = 10
    const password_hash = await bcrypt.hash(password, saltRounds)

    // Create user
    const user = await createUser({
      name,
      email,
      password_hash,
      type_id: type_id.toLowerCase(), // Convert to lowercase to match database constraint
      tier: tier.toLowerCase(),
    })

    // Generate session token
    const sessionToken = `user-session-${Date.now()}-${Math.random().toString(36).substring(7)}`

    // Set HTTP-only cookies
    res.cookie('userToken', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    })

    res.cookie('userId', user.id.toString(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    })

    return res.status(201).json({
      message: 'User created successfully',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        type_id: user.type_id,
        tier: user.tier,
      },
      token: sessionToken,
    })
  } catch (error: any) {
    console.error('User signup error:', error)
    return res.status(500).json({
      message: error.message || 'Signup failed',
    })
  }
})

router.post('/logout', async (req: Request, res: Response) => {
  res.clearCookie('userToken')
  res.clearCookie('userId')
  res.json({ message: 'Logged out successfully' })
})

export default router


