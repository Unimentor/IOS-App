---
name: iOS Workbook Integration Plan
overview: Create a comprehensive plan for integrating interactive workbooks into an iOS SwiftUI app, including data models, API integration, rendering logic, and progress tracking that syncs with the existing admin dashboard.
todos: []
---

# iOS Workbook Integration Plan

## Overview

This plan enables an iOS SwiftUI app to render interactive workbooks, save user progress, and sync data with the existing PostgreSQL database so admins can view progress in the web dashboard.

## Architecture Overview

```mermaid
flowchart TB
    iOSApp[iOS SwiftUI App] --> iOSBackend[iOS Backend Server]
    iOSBackend --> PostgreSQL[(PostgreSQL Database)]
    WebAdmin[Web Admin Dashboard] --> PostgreSQL
    iOSBackend --> API[Backend API Endpoints]
    
    subgraph iOSApp
        Auth[Authentication]
        WorkbookList[Workbook List View]
        WorkbookView[Workbook Renderer]
        ProgressTracker[Progress Tracker]
    end
    
    subgraph Database
        Users[users table]
        Workbooks[workbooks table]
        Instances[workbook_instances table]
        Answers[workbook_answers table]
    end
    
    iOSApp -->|Create/Login Users| Users
    iOSApp -->|Fetch Workbooks| Workbooks
    iOSApp -->|Create Instance| Instances
    iOSApp -->|Save Answers| Answers
    WebAdmin -->|View Progress| Answers
```



## Database Schema Reference

### Key Tables

**users**

- `id` (INTEGER, PRIMARY KEY)

- `name` (VARCHAR)

- `email` (VARCHAR, UNIQUE)

- `password_hash` (VARCHAR)

- `type_id` (VARCHAR) - Values: 'alchemist', 'architect', 'mixed' (lowercase)

- `tier` (VARCHAR) - Values: 'free', 'basic', 'standard', 'pro', 'elite' (lowercase)

- `created_at` (TIMESTAMP)

**workbooks**

- `id` (VARCHAR/UUID, PRIMARY KEY)

- `title` (VARCHAR)

- `json_structure` (JSONB) - Workbook structure (see below)

- `type_id` (VARCHAR) - Matches user type_id

- `tier` (VARCHAR) - Matches user tier

- `created_at` (TIMESTAMP)

**workbook_instances**

- `id` (VARCHAR/UUID, PRIMARY KEY)

- `user_id` (INTEGER, REFERENCES users.id)

- `workbook_id` (VARCHAR, REFERENCES workbooks.id)

- `last_saved_at` (TIMESTAMP, nullable)

- `data` (JSONB) - Contains `completed: boolean`, `completion_percentage: number`

**workbook_answers**

- `id` (UUID, PRIMARY KEY)

- `instance_id` (VARCHAR, REFERENCES workbook_instances.id)

- `field_key` (VARCHAR) - Format: `page{number}-section{number}-field{number}-{label}`

- `value` (JSONB) - Answer value (string, number, or array)

- `created_at` (TIMESTAMP)

- `updated_at` (TIMESTAMP)

- UNIQUE(instance_id, field_key)

## Workbook JSON Structure

The `json_structure` field in the `workbooks` table contains a JSON object with this structure:

```json
{
  "type": "workbook",
  "metadata": {
    "title": "Workbook Title",
    "description": "Optional description",
    "instructions": ["Instruction 1", "Instruction 2"],
    "convertedAt": "2024-01-01T00:00:00.000Z",
    "format": "docx"
  },
  "pages": [
    {
      "pageNumber": 1,
      "title": "Optional Page Title",
      "sections": [
        {
          "type": "section",
          "level": 1,
          "title": "Section Title",
          "content": [
            {
              "type": "text",
              "value": "Plain text content"
            },
            {
              "type": "input",
              "fieldKey": "page1-section0-field0-label_name",
              "label": "Label Text",
              "placeholder": "Enter value"
            },
            {
              "type": "textarea",
              "fieldKey": "page1-section0-field1-description",
              "label": "Description",
              "placeholder": "Enter description"
            },
            {
              "type": "radio",
              "fieldKey": "page1-section0-field2-question",
              "question": "Select an option",
              "options": ["Option 1", "Option 2", "Option 3"]
            }
          ]
        }
      ],
      "footer": {
        "copyright": "© 2024 Brandscaling™ Purpose → Profit → Purpose"
      }
    }
  ]
}
```



## Implementation Plan

### Phase 1: Database Connection & User Management

#### 1.1 Database Connection Setup

- Configure iOS backend to connect to PostgreSQL database

- Use connection details from `backend/src/config/database.ts` as reference

- Environment variables needed:

- `AURORA_HOST` or `DB_HOST`

- `AURORA_PORT` or `DB_PORT`

- `AURORA_DATABASE` or `DB_NAME`

- `AURORA_USER` or `DB_USER`

- `AURORA_PASSWORD` or `DB_PASSWORD`

#### 1.2 User Creation Endpoint

Create endpoint: `POST /api/user/auth/signup`

**Request Body:**

```json
{
  "name": "User Name",
  "email": "user@example.com",
  "password": "userpassword",
  "type_id": "Alchemist",  // or "Architect", "Mixed"
  "tier": "standard"  // or "free", "basic", "pro", "elite"
}
```



**Response:**

```json
{
  "message": "User created successfully",
  "user": {
    "id": 1,
    "name": "User Name",
    "email": "user@example.com",
    "type_id": "alchemist",
    "tier": "standard"
  },
  "token": "user-session-..."
}
```



**Implementation Notes:**

- Convert `type_id` and `tier` to lowercase before saving

- Hash password using bcrypt (10 salt rounds)

- Validate: type_id must be one of: Alchemist, Architect, Mixed

- Validate: tier must be one of: free, basic, standard, pro, elite

- Return 409 if email already exists

#### 1.3 User Login Endpoint

Create endpoint: `POST /api/user/auth/login`

**Request Body:**

```json
{
  "email": "user@example.com",
  "password": "userpassword"
}
```



**Response:**

```json
{
  "message": "Login successful",
  "user": {
    "id": 1,
    "name": "User Name",
    "email": "user@example.com",
    "type_id": "alchemist",
    "tier": "standard"
  },
  "token": "user-session-..."
}
```



**Implementation Notes:**

- Verify password using bcrypt.compare()

- Return 401 if email/password invalid

- Generate session token (can be simple string for now)

### Phase 2: Workbook Data Models (Swift)

#### 2.1 Swift Data Models

Create Swift structs matching the JSON structure:

```swift
// WorkbookStructure.swift
import Foundation

struct WorkbookStructure: Codable {
    let type: String
    let metadata: WorkbookMetadata
    let pages: [WorkbookPage]
}

struct WorkbookMetadata: Codable {
    let title: String?
    let description: String?
    let instructions: [String]?
    let convertedAt: String?
    let format: String?
}

struct WorkbookPage: Codable, Identifiable {
    let pageNumber: Int
    let title: String?
    let sections: [WorkbookSection]
    let footer: WorkbookFooter
    
    var id: Int { pageNumber }
}

struct WorkbookSection: Codable, Identifiable {
    let type: String
    let level: Int
    let title: String
    let content: [WorkbookField]
    
    var id: String { "\(level)-\(title)" }
}

struct WorkbookField: Codable, Identifiable {
    let type: FieldType
    let fieldKey: String?
    let label: String?
    let question: String?
    let value: String?
    let options: [String]?
    let placeholder: String?
    
    var id: String { fieldKey ?? UUID().uuidString }
    
    enum FieldType: String, Codable {
        case text
        case input
        case textarea
        case radio
    }
}

struct WorkbookFooter: Codable {
    let copyright: String
    let icon: String?
}

// Workbook Models
struct Workbook: Codable, Identifiable {
    let id: String
    let title: String
    let typeId: String?
    let tier: String?
    let jsonStructure: WorkbookStructure
    
    enum CodingKeys: String, CodingKey {
        case id
        case title
        case typeId = "type_id"
        case tier
        case jsonStructure = "json_structure"
    }
}

struct WorkbookInstance: Codable {
    let id: String
    let userId: Int
    let workbookId: String
    let lastSavedAt: String?
    let data: [String: Any]?
    
    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case workbookId = "workbook_id"
        case lastSavedAt = "last_saved_at"
        case data
    }
}

struct WorkbookAnswer: Codable {
    let fieldKey: String
    let value: AnyCodable  // Use AnyCodable for JSONB values
    let updatedAt: String?
    
    enum CodingKeys: String, CodingKey {
        case fieldKey = "field_key"
        case value
        case updatedAt = "updated_at"
    }
}
```



### Phase 3: API Service Layer (Swift)

#### 3.1 Network Service

Create `WorkbookAPIService.swift`:

```swift
import Foundation

class WorkbookAPIService {
    let baseURL: String
    let session: URLSession
    var authToken: String?
    var userId: Int?
    
    init(baseURL: String = "http://your-backend-url:5000") {
        self.baseURL = baseURL
        self.session = URLSession.shared
    }
    
    // MARK: - Authentication
    
    func signup(name: String, email: String, password: String, 
                typeId: String, tier: String) async throws -> User {
        // Implementation
    }
    
    func login(email: String, password: String) async throws -> User {
        // Implementation
    }
    
    // MARK: - Workbooks
    
    func getAssignedWorkbooks(userId: Int) async throws -> [Workbook] {
        // Query: SELECT * FROM workbooks WHERE type_id = $1 AND tier = $2
        // Implementation
    }
    
    func getOrCreateInstance(userId: Int, workbookId: String) async throws -> WorkbookInstance {
        // Implementation - see backend/src/db/queries.ts getOrCreateWorkbookInstance
    }
    
    func getWorkbookAnswers(instanceId: String) async throws -> [WorkbookAnswer] {
        // Query: SELECT * FROM workbook_answers WHERE instance_id = $1
        // Implementation
    }
    
    func saveAnswer(instanceId: String, fieldKey: String, value: Any) async throws {
        // POST to /api/user/workbooks/instances/{instanceId}/answers
        // Body: { "fieldKey": "...", "value": ... }
        // Implementation
    }
    
    func markComplete(instanceId: String) async throws {
        // POST to /api/user/workbooks/instances/{instanceId}/complete
        // Implementation
    }
    
    func getProgress(userId: Int) async throws -> [WorkbookProgress] {
        // Query: See backend/src/db/queries.ts getUserWorkbookProgress
        // Implementation
    }
}
```



#### 3.2 Database Query Functions

Reference implementation in `backend/src/db/queries.ts`:

**getUserAssignments(userId)** - Lines 144-180

- Get user's type_id and tier from users table

- Query workbooks where type_id and tier match (case-insensitive)

**getOrCreateWorkbookInstance(userId, workbookId)** - Lines 561-590

- Check if instance exists for user+workbook

- If exists, return it

- If not, create new instance with UUID, set last_saved_at to NULL

**upsertWorkbookAnswer(instanceId, fieldKey, value)** - Lines 620-650

- INSERT ... ON CONFLICT DO UPDATE

- Updates last_saved_at in workbook_instances table

**markWorkbookInstanceComplete(instanceId)** - Lines 671-690

- Updates instance.data with completed: true, completion_percentage: 100

### Phase 4: SwiftUI Workbook Renderer

#### 4.1 Workbook View Model

```swift
import SwiftUI
import Combine

@MainActor
class WorkbookViewModel: ObservableObject {
    @Published var workbook: Workbook
    @Published var instance: WorkbookInstance?
    @Published var answers: [String: Any] = [:]
    @Published var currentPageIndex: Int = 0
    @Published var progress: Double = 0.0
    @Published var isSaving: Bool = false
    @Published var isComplete: Bool = false
    
    private let apiService: WorkbookAPIService
    private var saveTimer: Timer?
    
    init(workbook: Workbook, apiService: WorkbookAPIService) {
        self.workbook = workbook
        self.apiService = apiService
    }
    
    func loadInstance() async {
        // Get or create instance
        // Load existing answers
        // Calculate initial progress
    }
    
    func saveAnswer(fieldKey: String, value: Any) {
        answers[fieldKey] = value
        debouncedSave(fieldKey: fieldKey, value: value)
    }
    
    private func debouncedSave(fieldKey: String, value: Any) {
        saveTimer?.invalidate()
        saveTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: false) { [weak self] _ in
            Task {
                await self?.performSave(fieldKey: fieldKey, value: value)
            }
        }
    }
    
    private func performSave(fieldKey: String, value: Any) async {
        guard let instanceId = instance?.id else { return }
        isSaving = true
        do {
            try await apiService.saveAnswer(
                instanceId: instanceId,
                fieldKey: fieldKey,
                value: value
            )
            await updateProgress()
        } catch {
            print("Failed to save answer: \(error)")
        }
        isSaving = false
    }
    
    func updateProgress() async {
        // Count total interactive fields
        // Count answered fields
        // Calculate percentage
        // If 100%, mark as complete
    }
    
    func markComplete() async {
        guard let instanceId = instance?.id else { return }
        do {
            try await apiService.markComplete(instanceId: instanceId)
            isComplete = true
        } catch {
            print("Failed to mark complete: \(error)")
        }
    }
}
```



#### 4.2 Workbook View

```swift
import SwiftUI

struct WorkbookView: View {
    @StateObject private var viewModel: WorkbookViewModel
    let workbook: Workbook
    
    init(workbook: Workbook, apiService: WorkbookAPIService) {
        self.workbook = workbook
        _viewModel = StateObject(wrappedValue: WorkbookViewModel(
            workbook: workbook,
            apiService: apiService
        ))
    }
    
    var body: some View {
        VStack(spacing: 0) {
            // Progress Bar
            ProgressView(value: viewModel.progress, total: 100.0)
                .padding()
            
            // Page Content
            TabView(selection: $viewModel.currentPageIndex) {
                ForEach(workbook.jsonStructure.pages) { page in
                    WorkbookPageView(
                        page: page,
                        answers: $viewModel.answers,
                        onAnswerChange: { fieldKey, value in
                            viewModel.saveAnswer(fieldKey: fieldKey, value: value)
                        }
                    )
                    .tag(page.pageNumber - 1)
                }
            }
            .tabViewStyle(.page)
            
            // Navigation
            HStack {
                Button("Previous") {
                    if viewModel.currentPageIndex > 0 {
                        viewModel.currentPageIndex -= 1
                    }
                }
                .disabled(viewModel.currentPageIndex == 0)
                
                Spacer()
                
                Text("Page \(viewModel.currentPageIndex + 1) of \(workbook.jsonStructure.pages.count)")
                
                Spacer()
                
                if viewModel.currentPageIndex == workbook.jsonStructure.pages.count - 1 {
                    Button("Complete") {
                        Task {
                            await viewModel.markComplete()
                        }
                    }
                    .disabled(viewModel.isComplete)
                } else {
                    Button("Next") {
                        if viewModel.currentPageIndex < workbook.jsonStructure.pages.count - 1 {
                            viewModel.currentPageIndex += 1
                        }
                    }
                }
            }
            .padding()
        }
        .task {
            await viewModel.loadInstance()
        }
    }
}
```



#### 4.3 Field Renderers

```swift
struct WorkbookPageView: View {
    let page: WorkbookPage
    @Binding var answers: [String: Any]
    let onAnswerChange: (String, Any) -> Void
    
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let title = page.title {
                    Text(title)
                        .font(.title)
                        .padding()
                }
                
                ForEach(page.sections) { section in
                    WorkbookSectionView(
                        section: section,
                        answers: $answers,
                        onAnswerChange: onAnswerChange
                    )
                }
                
                // Footer
                Text(page.footer.copyright)
                    .font(.caption)
                    .foregroundColor(.gray)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding()
            }
            .padding()
        }
    }
}

struct WorkbookSectionView: View {
    let section: WorkbookSection
    @Binding var answers: [String: Any]
    let onAnswerChange: (String, Any) -> Void
    
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(section.title)
                .font(.headline)
            
            ForEach(section.content) { field in
                FieldView(
                    field: field,
                    value: Binding(
                        get: { answers[field.fieldKey ?? ""] },
                        set: { newValue in
                            if let key = field.fieldKey {
                                onAnswerChange(key, newValue ?? "")
                            }
                        }
                    )
                )
            }
        }
        .padding()
        .background(Color(.systemGray6))
        .cornerRadius(8)
    }
}

struct FieldView: View {
    let field: WorkbookField
    @Binding var value: Any?
    
    var body: some View {
        switch field.type {
        case .text:
            Text(field.value ?? "")
                .padding(.vertical, 4)
        
        case .input:
            VStack(alignment: .leading) {
                if let label = field.label {
                    Text(label)
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                }
                TextField(
                    field.placeholder ?? "",
                    text: Binding(
                        get: { value as? String ?? "" },
                        set: { value = $0 }
                    )
                )
                .textFieldStyle(.roundedBorder)
            }
        
        case .textarea:
            VStack(alignment: .leading) {
                if let label = field.label {
                    Text(label)
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                }
                TextEditor(
                    text: Binding(
                        get: { value as? String ?? "" },
                        set: { value = $0 }
                    )
                )
                .frame(minHeight: 100)
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(Color(.systemGray4), lineWidth: 1)
                )
            }
        
        case .radio:
            VStack(alignment: .leading, spacing: 8) {
                if let question = field.question {
                    Text(question)
                        .font(.subheadline)
                        .fontWeight(.medium)
                }
                ForEach(field.options ?? [], id: \.self) { option in
                    HStack {
                        Button(action: {
                            value = option
                        }) {
                            HStack {
                                Image(systemName: value as? String == option ? "checkmark.circle.fill" : "circle")
                                    .foregroundColor(value as? String == option ? .blue : .gray)
                                Text(option)
                                Spacer()
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }
}
```



### Phase 5: Progress Tracking

#### 5.1 Progress Calculation

Implement progress calculation matching backend logic:

```swift
func calculateProgress(workbook: WorkbookStructure, answers: [String: Any]) -> Double {
    var totalFields = 0
    var answeredFields = 0
    
    for page in workbook.pages {
        for section in page.sections {
            for field in section.content {
                // Only count interactive fields
                if field.type == .input || field.type == .textarea || field.type == .radio {
                    totalFields += 1
                    
                    if let fieldKey = field.fieldKey,
                       let answer = answers[fieldKey] {
                        // Check if answer is not empty
                        let isEmpty = checkIfEmpty(answer)
                        if !isEmpty {
                            answeredFields += 1
                        }
                    }
                }
            }
        }
    }
    
    guard totalFields > 0 else { return 0 }
    return Double(answeredFields) / Double(totalFields) * 100.0
}

func checkIfEmpty(_ value: Any) -> Bool {
    if let string = value as? String {
        return string.trimmingCharacters(in: .whitespaces).isEmpty
    }
    if let array = value as? [Any] {
        return array.isEmpty
    }
    return false
}
```



#### 5.2 Auto-completion

When progress reaches 100%, automatically call `markComplete()`:

```swift
func updateProgress() async {
    let newProgress = calculateProgress(
        workbook: workbook.jsonStructure,
        answers: answers
    )
    
    progress = newProgress
    
    // Auto-mark as complete if all fields answered
    if newProgress >= 100.0 && !isComplete {
        await markComplete()
    }
}
```



### Phase 6: Data Synchronization

#### 6.1 Answer Saving Strategy

- **Debounced Auto-save**: Save answers 1 second after user stops typing

- **Batch saving**: Optionally batch multiple field saves

- **Offline support**: Queue saves if offline, sync when online

- **Error handling**: Retry failed saves with exponential backoff

#### 6.2 Sync with Admin Dashboard

The admin dashboard reads from the same database tables:

- `workbook_instances` - Shows last_saved_at, completion status

- `workbook_answers` - Shows all user answers

- Progress is calculated from answers vs. total fields in json_structure

No additional sync needed - both iOS and web read/write to same tables.

### Phase 7: Testing & Validation

#### 7.1 Test Scenarios

1. Create new user with EDNA type and tier

2. Fetch assigned workbooks based on type/tier

3. Start workbook (creates instance)

4. Fill in answers (auto-saves)

5. Navigate between pages

6. Complete workbook (marks as complete)

7. Verify admin dashboard shows progress

#### 7.2 Data Validation

- Ensure type_id and tier are lowercase when saving

- Validate fieldKey format matches: `page{number}-section{number}-field{number}-{label}`

- Ensure answers are saved as JSONB (can be string, number, or array)

- Verify last_saved_at updates on each answer save

## API Endpoints Reference

All endpoints are under `/api/user/workbooks`:

- `GET /` - Get assigned workbooks (requires userId in query/auth)

- `GET /progress` - Get user's workbook progress

- `GET /:workbookId/instance` - Get or create workbook instance

- `GET /instance/:instanceId` - Get instance by ID

- `GET /instances/:instanceId/answers` - Get all answers for instance

- `POST /instances/:instanceId/answers` - Save single answer

- `POST /instances/:instanceId/complete` - Mark workbook as complete

## Database Connection Notes

- Use PostgreSQL driver compatible with your iOS backend (e.g., node-postgres for Node.js backend)

- Connection pool recommended for performance

- Use parameterized queries to prevent SQL injection

- Handle connection errors gracefully

## Key Implementation Files to Reference

- `backend/src/db/queries.ts` - All database query functions

- `backend/src/routes/user/workbooks.ts` - API endpoint implementations

- `backend/src/routes/user/auth.ts` - Authentication endpoints

- `backend/src/utils/workbookConverter.ts` - Workbook structure format

- `frontend/components/WorkbookRenderer.tsx` - Web rendering logic (reference for iOS)

## Success Criteria

1. iOS app can create users with EDNA type and tier

2. iOS app can fetch workbooks assigned to user's type/tier

3. iOS app renders workbook pages with interactive fields

4. Answers auto-save to database

5. Progress calculates correctly (0-100%)

6. Completion status syncs to database

7. Admin dashboard shows iOS user progress correctly

