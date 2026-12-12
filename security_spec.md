# Security Specification (`ClearStream` Firestore Rules)

## 1. Data Invariants
1. A `/users/{userId}` document can only be read, created, updated, or deleted by the verified Google-authenticated user whose `request.auth.uid == userId`.
2. All subcollections (`/subscriptions/{channelId}`, `/watchLater/{videoId}`, `/history/{videoId}`) inherit strict ownership from the parent `/users/{userId}` path AND verify `ownerUid == request.auth.uid` on every write and `resource.data.ownerUid == request.auth.uid` on `list`.
3. `createdAt` / `savedAt` / `updatedAt` timestamps must match `request.time` on write and `createdAt` / `uid` / `ownerUid` are immutable after creation.
4. All document IDs (`userId`, `channelId`, `videoId`) are bounded to `<= 128` chars matching `^[a-zA-Z0-9_-]+$`.
5. No arbitrary shadow fields are permitted (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read on `/users/u1` -> `PERMISSION_DENIED`
2. Unverified email (`email_verified: false`) create on `/users/u1` -> `PERMISSION_DENIED`
3. Cross-user read `/users/u2` while signed in as `u1` -> `PERMISSION_DENIED`
4. Identity spoofing create `/users/u1` with `uid: "u2"` -> `PERMISSION_DENIED`
5. Shadow field injection on `/users/u1` (`isAdmin: true`) -> `PERMISSION_DENIED`
6. Forged client timestamp on `/users/u1` (`createdAt: "2020-01-01"`) -> `PERMISSION_DENIED`
7. Mutating immutable `uid` or `createdAt` on update `/users/u1` -> `PERMISSION_DENIED`
8. Negative `savedSeconds: -500` on `/users/u1` -> `PERMISSION_DENIED`
9. Oversized `channelId` (>128 chars) on `/users/u1/subscriptions/...` -> `PERMISSION_DENIED`
10. Cross-user subcollection write on `/users/u2/watchLater/vid1` -> `PERMISSION_DENIED`
11. Invalid `progressSeconds: -10` on `/users/u1/history/vid1` -> `PERMISSION_DENIED`
12. Unscoped/cross-user `list` query on `/users/u2/history` -> `PERMISSION_DENIED`
