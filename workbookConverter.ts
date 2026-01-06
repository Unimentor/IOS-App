import mammoth from 'mammoth'
import pdfParse from 'pdf-parse'

export interface ConvertedWorkbook {
  title: string
  structure: any
}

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
  metadata: {
    title?: string
    description?: string
    instructions?: string[]
    navigation?: any[]
    convertedAt: string
    format: string
  }
  pages: WorkbookPage[]
}

// Footer text to extract
const FOOTER_TEXT = '© 2024 Brandscaling™ Purpose → Profit → Purpose'

export async function convertDocxToJson(buffer: Buffer): Promise<ConvertedWorkbook> {
  try {
    const result = await mammoth.convertToHtml({ buffer })
    const html = result.value
    
    // Convert HTML to plain text while preserving structure
    // First, detect page breaks - they might appear as <p class="page-break"> or similar
    // Replace page breaks with a special marker
    let processedHtml = html
      .replace(/<p[^>]*class="[^"]*page-break[^"]*"[^>]*>/gi, '<PAGE_BREAK>')
      .replace(/<div[^>]*class="[^"]*page-break[^"]*"[^>]*>/gi, '<PAGE_BREAK>')
      .replace(/<br[^>]*class="[^"]*page-break[^"]*"[^>]*\/?>/gi, '<PAGE_BREAK>')
      .replace(/<w:br[^>]*type="page"[^>]*\/?>/gi, '<PAGE_BREAK>')
    
    // Replace block elements with newlines
    let text = processedHtml
      .replace(/<PAGE_BREAK>/gi, '\n---PAGE_BREAK---\n')
      .replace(/<p[^>]*>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<br[^>]*\/?>/gi, '\n')
      .replace(/<div[^>]*>/gi, '\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<h([1-6])[^>]*>/gi, '\n\n<h$1>')
      .replace(/<\/h[1-6]>/gi, '</h>\n\n')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/li>/gi, '')
      .replace(/<ul[^>]*>/gi, '\n')
      .replace(/<\/ul>/gi, '\n')
      .replace(/<ol[^>]*>/gi, '\n')
      .replace(/<\/ol>/gi, '\n')
    
    // Now remove remaining HTML tags but preserve text
    text = text
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#8217;/g, "'")
      .replace(/&#8220;/g, '"')
      .replace(/&#8221;/g, '"')
      .replace(/&#8211;/g, '–')
      .replace(/&#8212;/g, '—')
    
    // Clean up excessive newlines but preserve structure
    text = text
      .split('\n')
      .map(line => line.trim())
      .join('\n')
      .replace(/\n{4,}/g, '\n\n\n')
      .trim()

    // Extract title from HTML or use default
    const titleMatch = html.match(/<h1[^>]*>(.*?)<\/h1>/i)
    const title = titleMatch ? cleanHtmlText(titleMatch[1]) : 'Untitled Workbook'

    // Parse the workbook structure
    const structure = parseWorkbookStructure(text, 'docx', title)

    return {
      title,
      structure,
    }
  } catch (error) {
    throw new Error(`Failed to convert DOCX: ${error}`)
  }
}

export async function convertPdfToJson(buffer: Buffer): Promise<ConvertedWorkbook> {
  try {
    const data = await pdfParse(buffer)
    const text = data.text

    // Extract title from first line or use default
    const lines = text.split('\n').filter((line: string) => line.trim())
    const title = lines[0] || 'Untitled Workbook'

    // Parse the workbook structure
    const structure = parseWorkbookStructure(text, 'pdf', title)

    return {
      title: title.trim(),
      structure,
    }
  } catch (error) {
    throw new Error(`Failed to convert PDF: ${error}`)
  }
}

function parseWorkbookStructure(
  text: string,
  format: string,
  title: string
): WorkbookStructure {
  // Check for page break markers first
  const pageBreakMarker = '---PAGE_BREAK---'
  const hasPageBreaks = text.includes(pageBreakMarker)
  
  let allLines: string[] = []
  let pageBreakIndices: number[] = []
  
  if (hasPageBreaks) {
    // Split by page breaks
    const chunks = text.split(pageBreakMarker)
    let currentIndex = 0
    
    chunks.forEach((chunk, chunkIndex) => {
      const chunkLines = chunk
        .split('\n')
        .map((line) => line.trim())
        .filter((line, index, arr) => {
          if (line.length > 0) return true
          if (index > 0 && index < arr.length - 1) {
            const prev = arr[index - 1]
            const next = arr[index + 1]
            return prev.length > 0 && next.length > 0
          }
          return false
        })
      
      // Mark page break position (at the end of each chunk except the last)
      if (chunkIndex < chunks.length - 1) {
        pageBreakIndices.push(currentIndex + chunkLines.length)
      }
      
      allLines.push(...chunkLines)
      currentIndex += chunkLines.length
    })
  } else {
    // No page breaks, process normally
    allLines = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line, index, arr) => {
        if (line.length > 0) return true
        if (index > 0 && index < arr.length - 1) {
          const prev = arr[index - 1]
          const next = arr[index + 1]
          return prev.length > 0 && next.length > 0
        }
        return false
      })
  }

  // Find the "DECISION MASTERY WORKBOOK" heading
  const decisionMasteryIndex = allLines.findIndex(
    (line) => line.toUpperCase().includes('DECISION MASTERY WORKBOOK')
  )

  // Separate metadata and interactive content
  const metadataLines = decisionMasteryIndex >= 0 
    ? allLines.slice(0, decisionMasteryIndex) 
    : allLines.slice(0, Math.min(5, allLines.length))
  const interactiveLines =
    decisionMasteryIndex >= 0 
      ? allLines.slice(decisionMasteryIndex + 1) 
      : allLines.slice(Math.min(5, allLines.length))

  // Adjust page break indices to account for metadata removal
  const metadataOffset = decisionMasteryIndex >= 0 ? decisionMasteryIndex + 1 : Math.min(5, allLines.length)
  const adjustedPageBreakIndices = pageBreakIndices
    .map(idx => idx - metadataOffset)
    .filter(idx => idx >= 0 && idx < interactiveLines.length)

  // Extract metadata
  const metadata = extractMetadata(metadataLines, title, format)

  // Parse interactive content into pages
  const pages = parseInteractiveContent(interactiveLines, adjustedPageBreakIndices)

  return {
    type: 'workbook',
    metadata,
    pages,
  }
}

function extractMetadata(
  lines: string[],
  title: string,
  format: string
): WorkbookStructure['metadata'] {
  const metadata: WorkbookStructure['metadata'] = {
    title,
    convertedAt: new Date().toISOString(),
    format,
    instructions: [],
  }

  // Extract description and instructions from metadata lines
  const description: string[] = []
  const instructions: string[] = []

  for (const line of lines) {
    if (line.toLowerCase().includes('instruction') || line.toLowerCase().includes('how to')) {
      instructions.push(line)
    } else if (line.length > 0 && !line.match(/^[©™]/)) {
      description.push(line)
    }
  }

  if (description.length > 0) {
    metadata.description = description.join('\n')
  }

  if (instructions.length > 0) {
    metadata.instructions = instructions
  }

  return metadata
}

function parseInteractiveContent(lines: string[], pageBreakIndices: number[] = []): WorkbookPage[] {
  const pages: WorkbookPage[] = []
  let currentPage: WorkbookPage | null = null
  let currentSection: WorkbookSection | null = null
  let pageNumber = 1
  let fieldIndex = 0

  // Track current radio group
  let currentRadioGroup: {
    fieldKey: string
    question: string
    options: string[]
  } | null = null

  for (let i = 0; i < lines.length; i++) {
    // Check if we've reached a page break
    if (pageBreakIndices.length > 0 && pageBreakIndices.includes(i)) {
      // Finalize current page
      if (currentSection && currentPage) {
        currentPage.sections.push(currentSection)
      }
      if (currentPage && currentPage.sections.length > 0) {
        pages.push(currentPage)
      }
      
      // Start new page
      pageNumber++
      currentPage = {
        pageNumber,
        sections: [],
        footer: {
          copyright: FOOTER_TEXT,
        },
      }
      currentSection = null
      currentRadioGroup = null
      continue
    }
    const line = lines[i]
    const nextLine = i < lines.length - 1 ? lines[i + 1] : ''
    const prevLine = i > 0 ? lines[i - 1] : ''

    // Check for footer
    if (line.includes('©') && line.includes('Brandscaling')) {
      // Finalize current page if exists
      if (currentPage) {
        pages.push(currentPage)
      }
      continue
    }

    // Check if line contains both label and underscore (e.g., "Label: _______")
    const labelUnderscoreMatch = line.match(/^(.+?):\s*(_{3,})/)
    if (labelUnderscoreMatch) {
      const label = labelUnderscoreMatch[1].trim()
      const underscorePart = labelUnderscoreMatch[2]
      
      // Ensure we have page and section
      if (!currentPage) {
        currentPage = {
          pageNumber: 1,
          sections: [],
          footer: { copyright: FOOTER_TEXT },
        }
        pageNumber = 1
      }
      if (!currentSection) {
        currentSection = {
          type: 'section',
          level: 1,
          title: currentPage.title || 'Content',
          content: [],
        }
      }

      // Finalize any pending radio group
      if (currentRadioGroup && currentSection) {
        currentSection.content.push({
          type: 'radio',
          fieldKey: currentRadioGroup.fieldKey,
          question: currentRadioGroup.question,
          options: currentRadioGroup.options,
        })
        currentRadioGroup = null
      }

      const fieldKey = generateFieldKey(
        currentPage.pageNumber,
        currentPage.sections.length,
        fieldIndex++,
        label
      )

      const isTextarea = underscorePart.length > 50

      if (currentSection) {
        currentSection.content.push({
          type: isTextarea ? 'textarea' : 'input',
          fieldKey,
          label: label,
          placeholder: label,
        })
      }
      continue
    }

    // Check if this is a major heading (H1/H2 level) - starts a new page
    if (isMajorHeading(line)) {
      // Save previous page if exists
      if (currentPage && currentPage.sections.length > 0) {
        pages.push(currentPage)
      }

      // Start new page
      pageNumber++
      currentPage = {
        pageNumber,
        title: line,
        sections: [],
        footer: {
          copyright: FOOTER_TEXT,
        },
      }
      currentSection = null
      currentRadioGroup = null
      continue
    }

    // Check if this is a section heading (H3/H4 level)
    if (isSectionHeading(line)) {
      // Add current section to page if exists
      if (currentSection && currentPage) {
        currentPage.sections.push(currentSection)
      }

      // Start new section
      currentSection = {
        type: 'section',
        level: getHeadingLevel(line),
        title: line,
        content: [],
      }
      currentRadioGroup = null
      continue
    }

    // Ensure we have a page and section - create them if they don't exist
    if (!currentPage) {
      currentPage = {
        pageNumber: pageNumber || 1,
        sections: [],
        footer: {
          copyright: FOOTER_TEXT,
        },
      }
      // If this is the first page and we haven't set pageNumber yet, ensure it's 1
      if (pageNumber === 0) {
        pageNumber = 1
        currentPage.pageNumber = 1
      }
    }

    if (!currentSection) {
      currentSection = {
        type: 'section',
        level: 1,
        title: currentPage.title || 'Content',
        content: [],
      }
    }

    // Detect underscore lines (input fields)
    if (isUnderscoreLine(line)) {
      // Finalize any pending radio group
      if (currentRadioGroup && currentSection) {
        currentSection.content.push({
          type: 'radio',
          fieldKey: currentRadioGroup.fieldKey,
          question: currentRadioGroup.question,
          options: currentRadioGroup.options,
        })
        currentRadioGroup = null
      }

      // Extract label from previous line or context
      const label = extractLabelFromContext(lines, i)
      const fieldKey = generateFieldKey(
        currentPage?.pageNumber || pageNumber,
        currentPage?.sections.length || 0,
        fieldIndex++,
        label
      )

      // Determine if it's input or textarea based on length and context
      // Long underscore lines or multiple consecutive underscore lines = textarea
      const isTextarea = 
        line.length > 50 || 
        (nextLine && isUnderscoreLine(nextLine)) ||
        (i > 0 && lines[i - 1] && isUnderscoreLine(lines[i - 1]))

      if (currentSection) {
        currentSection.content.push({
          type: isTextarea ? 'textarea' : 'input',
          fieldKey,
          label: label || 'Enter your answer',
          placeholder: label || 'Enter your answer',
        })
      }
      continue
    }

    // Detect checkbox symbols (☐ or □) - convert to radio buttons
    if (isCheckboxLine(line)) {
      const optionText = extractCheckboxText(line)

      // Check if this starts a new radio group (has question text before it)
      const questionText = extractQuestionFromContext(lines, i)

      if (questionText && (!currentRadioGroup || currentRadioGroup.question !== questionText)) {
        // Finalize previous radio group if exists
        if (currentRadioGroup) {
          currentSection.content.push({
            type: 'radio',
            fieldKey: currentRadioGroup.fieldKey,
            question: currentRadioGroup.question,
            options: currentRadioGroup.options,
          })
        }

        // Start new radio group
        const fieldKey = generateFieldKey(
          pageNumber,
          currentPage.sections.length,
          fieldIndex++,
          questionText
        )
        currentRadioGroup = {
          fieldKey,
          question: questionText,
          options: [optionText],
        }
      } else if (currentRadioGroup) {
        // Add to existing radio group
        currentRadioGroup.options.push(optionText)
      } else {
        // Create new radio group with default question
        const fieldKey = generateFieldKey(
          pageNumber,
          currentPage.sections.length,
          fieldIndex++,
          'Select an option'
        )
        currentRadioGroup = {
          fieldKey,
          question: 'Select an option',
          options: [optionText],
        }
      }
      continue
    }

    // Regular text content - be more lenient, add any non-empty line
    if (line.trim().length > 0 && !line.match(/^[©™]/)) {
      // Ensure we have a page and section before adding content
      if (!currentPage) {
        currentPage = {
          pageNumber: 1,
          sections: [],
          footer: {
            copyright: FOOTER_TEXT,
          },
        }
        pageNumber = 1
      }

      if (!currentSection) {
        currentSection = {
          type: 'section',
          level: 1,
          title: currentPage.title || 'Content',
          content: [],
        }
      }

      // Finalize any pending radio group before adding text
      if (currentRadioGroup && currentSection) {
        currentSection.content.push({
          type: 'radio',
          fieldKey: currentRadioGroup.fieldKey,
          question: currentRadioGroup.question,
          options: currentRadioGroup.options,
        })
        currentRadioGroup = null
      }

      if (currentSection) {
        // Check if this line should be combined with previous text or kept separate
        // Only combine if it's a continuation (short line, doesn't end with punctuation)
        const shouldCombine = 
          currentSection.content.length > 0 &&
          currentSection.content[currentSection.content.length - 1].type === 'text' &&
          line.length < 80 &&
          !line.match(/^[A-Z]/) && // Doesn't start with capital (likely new sentence)
          !line.endsWith('.') &&
          !line.endsWith('!') &&
          !line.endsWith('?') &&
          !line.endsWith(':')
        
        if (shouldCombine) {
          // Append to previous text with a space
          const lastField = currentSection.content[currentSection.content.length - 1]
          lastField.value = (lastField.value || '') + ' ' + line
        } else {
          // Add as new text field
          currentSection.content.push({
            type: 'text',
            value: line,
          })
        }
      }
    }
  }

  // Finalize any pending radio group
  if (currentRadioGroup && currentSection) {
    currentSection.content.push({
      type: 'radio',
      fieldKey: currentRadioGroup.fieldKey,
      question: currentRadioGroup.question,
      options: currentRadioGroup.options,
    })
  }

  // Add final section to page
  if (currentSection && currentPage) {
    currentPage.sections.push(currentSection)
  }

  // Add final page
  if (currentPage && currentPage.sections.length > 0) {
    pages.push(currentPage)
  }

  // Ensure at least one page exists with content
  if (pages.length === 0) {
    // If no pages were created, create a default page with all interactive content
    const defaultSection: WorkbookSection = {
      type: 'section',
      level: 1,
      title: 'Content',
      content: [],
    }

    // Re-parse lines to extract any content that might have been missed
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      
      // Skip empty lines and footer
      if (!line.trim() || line.includes('©') || line.includes('Brandscaling')) {
        continue
      }

      // Add as text content if no other pattern matches
      if (!isUnderscoreLine(line) && !isCheckboxLine(line) && !isMajorHeading(line) && !isSectionHeading(line)) {
        defaultSection.content.push({
          type: 'text',
          value: line,
        })
      }
    }

    pages.push({
      pageNumber: 1,
      sections: defaultSection.content.length > 0 ? [defaultSection] : [
        {
          type: 'section',
          level: 1,
          title: 'Content',
          content: [
            {
              type: 'text',
              value: 'No content found. Please check the workbook format.',
            },
          ],
        },
      ],
      footer: {
        copyright: FOOTER_TEXT,
      },
    })
  }

  return pages
}

function isMajorHeading(line: string): boolean {
  // Major headings are typically:
  // - All caps with 3+ words
  // - Start with "QUESTION" or "PART"
  // - Standalone lines that look like titles
  return (
    (line.match(/^[A-Z][A-Z\s]{10,}$/) && line.split(/\s+/).length >= 3) ||
    line.match(/^(QUESTION|PART|SECTION)\s+\d+/i) !== null ||
    (line.length > 15 && line.length < 100 && line === line.toUpperCase() && !line.includes('_'))
  )
}

function isSectionHeading(line: string): boolean {
  // Section headings are:
  // - Lines starting with numbers (1., 2., etc.)
  // - Lines in title case or all caps (shorter than major headings)
  // - Lines ending with colon
  return (
    line.match(/^\d+[\.\)]\s+[A-Z]/) !== null ||
    (line.match(/^[A-Z][a-z]+(\s+[A-Z][a-z]+)*:?$/) !== null && line.length < 50) ||
    (line.endsWith(':') && line.length < 80)
  )
}

function getHeadingLevel(line: string): number {
  if (line.match(/^(QUESTION|PART)/i)) return 1
  if (line.match(/^\d+[\.\)]/)) return 2
  if (line.endsWith(':')) return 3
  return 2
}

function isUnderscoreLine(line: string): boolean {
  // Lines that are primarily underscores (3+ consecutive underscores)
  // Also check for lines that are mostly underscores with minimal other characters
  const underscoreCount = (line.match(/_/g) || []).length
  const totalLength = line.length
  // If more than 70% of the line is underscores, consider it an input field
  return (
    line.match(/^_{3,}$/) !== null ||
    (underscoreCount >= 3 && underscoreCount / totalLength > 0.7) ||
    line.match(/^_{10,}/) !== null // Lines starting with 10+ underscores
  )
}

function isCheckboxLine(line: string): boolean {
  // Lines starting with checkbox symbols
  return line.match(/^[☐□☑✓]\s+/) !== null || line.match(/^\[[\sxX]\]\s+/) !== null
}

function extractCheckboxText(line: string): string {
  // Remove checkbox symbols and clean up
  return line
    .replace(/^[☐□☑✓]\s+/, '')
    .replace(/^\[[\sxX]\]\s+/, '')
    .trim()
}

function extractLabelFromContext(lines: string[], currentIndex: number): string {
  // Look backwards for label (text ending with : or ) or on previous line)
  // Check up to 5 lines back to find the label
  for (let i = currentIndex - 1; i >= Math.max(0, currentIndex - 5); i--) {
    const prevLine = lines[i].trim()
    
    // Skip empty lines, underscore lines, and checkbox lines
    if (prevLine.length === 0 || isUnderscoreLine(prevLine) || isCheckboxLine(prevLine)) {
      continue
    }
    
    // Check for labels ending with colon or closing parenthesis
    if (prevLine.endsWith(':') || prevLine.endsWith(')')) {
      return prevLine.replace(/[:)]\s*$/, '').trim()
    }
    
    // If it's a short line (likely a label), use it
    if (prevLine.length > 0 && prevLine.length < 150 && !isMajorHeading(prevLine) && !isSectionHeading(prevLine)) {
      // Check if next line after this is the underscore line
      if (i === currentIndex - 1) {
        return prevLine
      }
    }
  }
  return ''
}

function extractQuestionFromContext(lines: string[], currentIndex: number): string {
  // Look backwards for question text (lines with "QUESTION", ":", or question patterns)
  // Check up to 10 lines back to find the question
  for (let i = currentIndex - 1; i >= Math.max(0, currentIndex - 10); i--) {
    const prevLine = lines[i].trim()
    
    // Skip empty lines, underscore lines, and checkbox lines
    if (prevLine.length === 0 || isUnderscoreLine(prevLine) || isCheckboxLine(prevLine)) {
      continue
    }
    
    // Check if it's a question heading (QUESTION 1:, QUESTION 2:, etc.)
    if (prevLine.match(/^QUESTION\s+\d+/i)) {
      return prevLine
    }
    
    // Check if it ends with colon or question mark (likely a question)
    if (prevLine.endsWith(':') || prevLine.endsWith('?')) {
      // Make sure it's not just a label (too short)
      if (prevLine.length > 10) {
        return prevLine
      }
    }
    
    // Check if it's a section heading that could be a question
    if (isSectionHeading(prevLine) && prevLine.length < 150 && prevLine.length > 5) {
      return prevLine
    }
    
    // Check for question patterns like "Did...?", "What...?", "How...?"
    if (prevLine.match(/^(Did|What|How|When|Where|Why|Which|Who)\s+/i) && prevLine.length < 200) {
      return prevLine
    }
  }
  return ''
}

function generateFieldKey(pageNumber: number, sectionIndex: number, fieldIndex: number, label?: string): string {
  if (label) {
    // Sanitize label for use as field key
    const sanitized = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 50)
    return `page${pageNumber}-section${sectionIndex}-${sanitized || `field${fieldIndex}`}`
  }
  return `page${pageNumber}-section${sectionIndex}-field${fieldIndex}`
}

function cleanHtmlText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

