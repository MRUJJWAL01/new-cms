# Part 50 — UI/API hardening

- React-Toastify is the application toast renderer. Existing `useToast()` callers keep the same API, so success/error messages are centralized without page rewrites.
- Operational `Modal` forms now render as right-side full-height drawers. Confirmation dialogs remain centered.
- Concurrent identical GET requests are deduplicated only while in flight. No business response is cached after completion, so fresh data is not hidden.
- Frontend API failures emit safe structured console diagnostics (method, relative URL, HTTP status, error code, request ID and message). Expected unauthenticated `/auth/refresh` 401 during login-page hydration is not logged as an application error.
- Backend central error logs include request ID, method, path and status. Database logging continues to include PostgreSQL diagnostic metadata without logging SQL or credentials.
