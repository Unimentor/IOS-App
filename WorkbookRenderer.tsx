'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'

interface WorkbookField {
  type: 'text' | 'input' | 'textarea' | 'radio'
  fieldKey?: string
  label?: string
  question?: string
  value?: string
  options?: string[]
  placeholder?: string
}

interface WorkbookSection {
  type: 'section'
  level: number
  title: string
  content: WorkbookField[]
}

interface WorkbookPage {
  pageNumber: number
  title?: string
  sections: WorkbookSection[]
  footer: {
    copyright: string
    icon?: string
  }
}

interface WorkbookStructure {
  type: 'workbook'
  metadata?: {
    title?: string
    description?: string
    instructions?: string[]
    convertedAt?: string
    format?: string
  }
  pages: WorkbookPage[]
}

interface WorkbookRendererProps {
  structure: any
  instanceId: string
  initialAnswers?: Record<string, any>
  onProgressChange?: (progress: number) => void
}

export default function WorkbookRenderer({
  structure,
  instanceId,
  initialAnswers = {},
  onProgressChange,
}: WorkbookRendererProps) {
  const router = useRouter()
  const [answers, setAnswers] = useState<Record<string, any>>(initialAnswers)
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [currentPage, setCurrentPage] = useState(0)
  const [isCompleting, setIsCompleting] = useState(false)

  // Auto-save function
  const saveField = useCallback(
    async (fieldKey: string, value: any) => {
      if (instanceId.startsWith('demo-')) return // Skip saving for demo instances

      setSaving((prev) => ({ ...prev, [fieldKey]: true }))

      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'
        await fetch(`${apiUrl}/api/user/workbooks/instances/${instanceId}/answers`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify({
            fieldKey,
            value,
          }),
        })
      } catch (error) {
        console.warn('Failed to save field:', error)
      } finally {
        setSaving((prev) => ({ ...prev, [fieldKey]: false }))
      }
    },
    [instanceId]
  )

  // Debounced save
  const debouncedSave = useCallback(
    (() => {
      const timers: Record<string, NodeJS.Timeout> = {}
      return (fieldKey: string, value: any) => {
        if (timers[fieldKey]) {
          clearTimeout(timers[fieldKey])
        }
        timers[fieldKey] = setTimeout(() => {
          saveField(fieldKey, value)
          delete timers[fieldKey]
        }, 1000) // 1 second debounce
      }
    })(),
    [saveField]
  )

  const handleFieldChange = useCallback(
    (fieldKey: string, value: any) => {
      setAnswers((prev) => ({ ...prev, [fieldKey]: value }))
      debouncedSave(fieldKey, value)
    },
    [debouncedSave]
  )

  const markWorkbookComplete = useCallback(async () => {
    if (instanceId.startsWith('demo-') || isCompleting) return // Skip for demo instances or if already completing

    setIsCompleting(true)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'
      await fetch(`${apiUrl}/api/user/workbooks/instances/${instanceId}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      })
    } catch (error) {
      console.warn('Failed to mark workbook as complete:', error)
      setIsCompleting(false) // Reset on error so it can be retried
    }
  }, [instanceId, isCompleting])

  // Calculate progress - only count interactive fields
  useEffect(() => {
    if (!structure || !onProgressChange) return

    const workbookStructure = structure as WorkbookStructure
    const pages = workbookStructure.pages || []

    let totalFields = 0
    let answeredFields = 0

    pages.forEach((page) => {
      page.sections.forEach((section) => {
        section.content.forEach((field) => {
          // Only count interactive fields (input, textarea, radio)
          if (field.type === 'input' || field.type === 'textarea' || field.type === 'radio') {
            totalFields++
            const fieldKey = field.fieldKey
            if (fieldKey && answers[fieldKey] !== undefined && answers[fieldKey] !== null && answers[fieldKey] !== '') {
              // Check if the value is not empty (handle strings, arrays, etc.)
              const value = answers[fieldKey]
              const isEmpty = 
                value === '' ||
                value === null ||
                value === undefined ||
                (Array.isArray(value) && value.length === 0) ||
                (typeof value === 'string' && value.trim() === '')
              
              if (!isEmpty) {
                answeredFields++
              }
            }
          }
        })
      })
    })

    const progress = totalFields > 0 ? Math.round((answeredFields / totalFields) * 100) : 0
    const finalProgress = Math.min(progress, 100) // Cap at 100%
    onProgressChange(finalProgress)

    // Mark as complete if all fields are answered (100% progress)
    if (finalProgress === 100 && totalFields > 0 && answeredFields === totalFields) {
      markWorkbookComplete()
    }
  }, [answers, structure, onProgressChange, instanceId, markWorkbookComplete])

  // Normalize structure - handle both old and new formats
  // Memoize to avoid re-parsing on every render
  const normalizedStructure: WorkbookStructure = useMemo(() => {
    // First, check if structure is a string that needs parsing
    let parsedStructure = structure
    if (typeof structure === 'string') {
      try {
        parsedStructure = JSON.parse(structure)
      } catch (e) {
        console.error('Failed to parse structure:', e)
        parsedStructure = null
      }
    }

    if (!parsedStructure) {
      return {
        type: 'workbook',
        metadata: {},
        pages: [],
      }
    }

    return parsedStructure?.pages
      ? (parsedStructure as WorkbookStructure)
      : {
          type: 'workbook',
          metadata: parsedStructure?.metadata || {},
          pages: parsedStructure?.sections
            ? [
                {
                  pageNumber: 1,
                  sections: parsedStructure.sections.map((s: any) => ({
                    type: 'section' as const,
                    level: s.level || 1,
                    title: s.title || '',
                    content: s.content || [],
                  })),
                  footer: {
                    copyright: '© 2024 Brandscaling™ Purpose → Profit → Purpose',
                  },
                },
              ]
            : [],
        }
  }, [structure])

  // Debug logging
  useEffect(() => {
    if (!normalizedStructure.pages || normalizedStructure.pages.length === 0) {
      console.warn('Workbook structure has no pages:', {
        structure,
        normalizedStructure,
      })
    } else {
      console.log('Workbook structure loaded:', {
        pageCount: normalizedStructure.pages.length,
        firstPage: normalizedStructure.pages[0],
        metadata: normalizedStructure.metadata,
      })
    }
  }, [structure, normalizedStructure])

  const pages = normalizedStructure.pages || []
  const currentPageData = pages[currentPage]

  const handlePreviousPage = () => {
    if (currentPage > 0) {
      setCurrentPage(currentPage - 1)
      // Scroll to top of page container smoothly
      setTimeout(() => {
        const pageElement = document.getElementById(`workbook-page-${currentPage - 1}`)
        if (pageElement) {
          pageElement.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 100)
    }
  }

  const handleNextPage = () => {
    if (currentPage < pages.length - 1) {
      setCurrentPage(currentPage + 1)
      // Scroll to top of page container smoothly
      setTimeout(() => {
        const pageElement = document.getElementById(`workbook-page-${currentPage + 1}`)
        if (pageElement) {
          pageElement.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 100)
    } else {
      // On last page, handle completion
      handleComplete()
    }
  }

  const handleComplete = () => {
    // Mark workbook as complete and navigate to dashboard
    if (window.confirm('Congratulations! You have completed the workbook. Would you like to return to your dashboard?')) {
      router.push('/user-dashboard')
    }
  }

  const renderField = (field: WorkbookField, index: number): JSX.Element | null => {
    if (!field.fieldKey && field.type === 'text') {
      return (
        <p key={`text-${index}`} className="mb-4 text-gray-700 whitespace-pre-wrap">
          {field.value}
        </p>
      )
    }

    const fieldKey = field.fieldKey || `field-${index}`
    const currentValue = answers[fieldKey] !== undefined ? answers[fieldKey] : ''

    switch (field.type) {
      case 'input':
        return (
          <div key={fieldKey} className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              {field.label || 'Enter your answer'}
            </label>
            <input
              type="text"
              value={currentValue}
              onChange={(e) => handleFieldChange(fieldKey, e.target.value)}
              className="input-field"
              placeholder={field.placeholder || field.label || 'Enter your answer'}
            />
            {saving[fieldKey] && (
              <p className="text-xs text-gray-500 mt-1">Saving...</p>
            )}
          </div>
        )

      case 'textarea':
        return (
          <div key={fieldKey} className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              {field.label || 'Enter your answer'}
            </label>
            <textarea
              value={currentValue}
              onChange={(e) => handleFieldChange(fieldKey, e.target.value)}
              className="input-field min-h-[100px]"
              placeholder={field.placeholder || field.label || 'Enter your answer'}
            />
            {saving[fieldKey] && (
              <p className="text-xs text-gray-500 mt-1">Saving...</p>
            )}
          </div>
        )

      case 'radio':
        return (
          <div key={fieldKey} className="mb-6">
            {field.question && (
              <label className="block text-sm font-medium text-gray-900 mb-3">
                {field.question}
              </label>
            )}
            <div className="space-y-2">
              {field.options?.map((option, optIndex) => (
                <label key={optIndex} className="flex items-center cursor-pointer group">
                  <input
                    type="radio"
                    name={fieldKey}
                    value={option}
                    checked={currentValue === option}
                    onChange={(e) => handleFieldChange(fieldKey, e.target.value)}
                    className="w-4 h-4 text-primary border-gray-300 focus:ring-primary focus:ring-2"
                  />
                  <span className="ml-3 text-sm text-gray-700 group-hover:text-gray-900">
                    {option}
                  </span>
                </label>
              ))}
            </div>
            {saving[fieldKey] && (
              <p className="text-xs text-gray-500 mt-2">Saving...</p>
            )}
          </div>
        )

      case 'text':
      default:
        // Render text with proper line breaks and spacing
        const textValue = field.value || ''
        // Split by newlines and render each line
        const textLines = textValue.split('\n').filter(line => line.trim().length > 0)
        
        if (textLines.length === 0) {
          return null
        }
        
        return (
          <div key={`text-${index}`} className="mb-4">
            {textLines.map((line, lineIdx) => (
              <p key={lineIdx} className="text-gray-700 mb-2 leading-relaxed">
                {line}
              </p>
            ))}
          </div>
        )
    }
  }

  const renderSection = (section: WorkbookSection, index: number) => {
    // Determine heading style based on level
    const headingClass = 
      section.level === 1 ? 'text-3xl font-bold mb-6 mt-8' :
      section.level === 2 ? 'text-2xl font-bold mb-5 mt-6' :
      section.level === 3 ? 'text-xl font-semibold mb-4 mt-5' :
      section.level === 4 ? 'text-lg font-semibold mb-3 mt-4' :
      'text-lg font-semibold mb-4'
    
    return (
      <div key={index} className="mb-8">
        {section.title && section.title.trim() && (
          <h2 className={`${headingClass} text-gray-900 border-b border-gray-200 pb-2`}>
            {section.title}
          </h2>
        )}
        <div className="space-y-4 mt-4">
          {section.content.map((field, idx) => renderField(field, idx))}
        </div>
      </div>
    )
  }

  const renderMetadata = () => {
    if (!normalizedStructure.metadata) return null

    const { metadata } = normalizedStructure

    return (
      <div className="mb-8 p-6 bg-gray-50 rounded-lg border border-gray-200">
        {metadata.title && (
          <h1 className="text-2xl font-bold text-gray-900 mb-4">{metadata.title}</h1>
        )}
        {metadata.description && (
          <div className="mb-4">
            <p className="text-gray-700 whitespace-pre-wrap">{metadata.description}</p>
          </div>
        )}
        {metadata.instructions && metadata.instructions.length > 0 && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-gray-900 mb-2">Instructions:</h3>
            <ul className="list-disc list-inside space-y-1 text-sm text-gray-700">
              {metadata.instructions.map((instruction, idx) => (
                <li key={idx}>{instruction}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )
  }

  const renderFooter = (footer: WorkbookPage['footer']) => {
    return (
      <div className="mt-8 pt-6 border-t border-gray-200 text-center">
        <p className="text-xs text-gray-500">{footer.copyright}</p>
        {footer.icon && (
          <div className="mt-2">
            {/* Placeholder for Brandscaling icon - can be replaced with actual icon component */}
            <div className="inline-block w-8 h-8 bg-primary rounded"></div>
          </div>
        )}
      </div>
    )
  }

  if (!pages || pages.length === 0) {
    return (
      <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
        <p className="text-yellow-800 text-sm font-semibold mb-2">
          This workbook doesn't have any pages yet.
        </p>
        <p className="text-yellow-700 text-xs">
          The structure may need to be configured. Please check the workbook conversion.
        </p>
        <details className="mt-2">
          <summary className="text-xs text-yellow-700 cursor-pointer">Debug Info</summary>
          <pre className="mt-2 text-xs bg-yellow-100 p-2 rounded overflow-auto max-h-40">
            {JSON.stringify({ structure, parsedStructure, normalizedStructure }, null, 2)}
          </pre>
        </details>
      </div>
    )
  }

  if (!currentPageData) {
    return (
      <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
        <p className="text-red-800 text-sm font-semibold mb-2">Page not found</p>
        <p className="text-red-700 text-xs">
          Current page: {currentPage + 1}, Total pages: {pages.length}
        </p>
      </div>
    )
  }

  // Check if current page has content
  const hasContent = currentPageData.sections && currentPageData.sections.length > 0
  if (!hasContent) {
    return (
      <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
        <p className="text-yellow-800 text-sm">
          Page {currentPage + 1} has no content.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Metadata Section */}
      {renderMetadata()}

      {/* Page Content */}
      <div 
        id={`workbook-page-${currentPage}`}
        className="bg-white rounded-lg border border-gray-200 p-6 min-h-[600px]"
      >
        {currentPageData.title && (
          <h1 className="text-2xl font-bold text-gray-900 mb-6">{currentPageData.title}</h1>
        )}

        <div className="space-y-6">
          {currentPageData.sections.map((section, index) => renderSection(section, index))}
        </div>

        {/* Footer */}
        {renderFooter(currentPageData.footer)}
      </div>

      {/* Page Navigation */}
      <div className="flex items-center justify-between bg-white rounded-lg border border-gray-200 p-4">
        <button
          onClick={handlePreviousPage}
          disabled={currentPage === 0}
          className={`px-4 py-2 rounded-lg font-medium transition-colors ${
            currentPage === 0
              ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
              : 'bg-primary text-white hover:bg-primary/90'
          }`}
        >
          ← Previous
        </button>

        <div className="text-sm text-gray-600">
          Page {currentPage + 1} of {pages.length}
        </div>

        {currentPage === pages.length - 1 ? (
          <button
            onClick={handleComplete}
            className="px-4 py-2 rounded-lg font-medium transition-colors bg-green-600 text-white hover:bg-green-700"
          >
            ✓ Complete
          </button>
        ) : (
          <button
            onClick={handleNextPage}
            className="px-4 py-2 rounded-lg font-medium transition-colors bg-primary text-white hover:bg-primary/90"
          >
            Next →
          </button>
        )}
      </div>
    </div>
  )
}

