# Architecture
The React client consumes a streaming chat API. The server uses the official MCP client against the same authenticated endpoint available to external clients. The model interprets text. The transaction boundary determines eligibility and placement.
```mermaid
flowchart LR
 Web --> Genie --> MCP
 Assistant --> MCP
 Genie --> Gemini
 MCP --> Commerce --> Firestore
 Commerce --> Catalogue
 Firebase --> Web
```
Users, cart versions, confirmation state and order snapshots are scoped to the authenticated identity. Use the checked archive in development and bundle only catalogue JSON at deployment. Never send restaurant descriptions to an assistant.
