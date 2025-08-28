;; DeviceNFT - Sophisticated SIP-009 compliant NFT for device ownership with advanced features

;; Traits
(define-trait nft-trait
  {
    (get-owner (uint) (response (optional principal) uint))
    (transfer (uint principal principal) (response bool uint))
  }
)

;; Constants
(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-TOKEN-ID u101)
(define-constant ERR-ALREADY-MINTED u102)
(define-constant ERR-INVALID-METADATA u103)
(define-constant ERR-PAUSED u104)
(define-constant ERR-INVALID-RECIPIENT u105)
(define-constant ERR-INSUFFICIENT-PERMISSION u106)
(define-constant ERR-TOKEN-NOT-FOUND u107)
(define-constant ERR-APPROVAL-EXISTS u108)
(define-constant ERR-NO-APPROVAL u109)
(define-constant ERR-ROYALTY-TOO-HIGH u110)
(define-constant MAX-ROYALTY-PERCENT u10000) ;; 100% in basis points
(define-constant MAX-METADATA-LEN u512)
(define-constant CONTRACT-OWNER tx-sender)

;; Data Variables
(define-data-var contract-paused bool false)
(define-data-var admin principal CONTRACT-OWNER)
(define-data-var last-token-id uint u0)
(define-data-var royalty-recipient principal CONTRACT-OWNER)
(define-data-var royalty-percent uint u500) ;; 5% default

;; Data Maps
(define-map token-metadata uint 
  {
    serial-number: (string-ascii 64),
    model: (string-ascii 64),
    manufacturer: (string-ascii 128),
    purchase-date: uint,
    description: (string-utf8 256),
    image-uri: (optional (string-ascii 256))
  }
)

(define-map token-owners uint principal)
(define-map token-approvals uint (optional principal))
(define-map token-royalties uint { recipient: principal, percent: uint })
(define-map burn-history uint { burner: principal, timestamp: uint })
(define-map transfer-history uint (list 10 { from: principal, to: principal, timestamp: uint }))

;; Non-Fungible Token Definition
(define-non-fungible-token device-nft uint)

;; Private Functions
(define-private (is-owner (token-id uint) (user principal))
  (is-eq (map-get? token-owners token-id) (some user))
)

(define-private (is-approved (token-id uint) (user principal))
  (is-eq (map-get? token-approvals token-id) (some user))
)

(define-private (has-permission (token-id uint) (user principal))
  (or (is-owner token-id user) (is-approved token-id user))
)

(define-private (update-transfer-history (token-id uint) (from principal) (to principal))
  (let ((current-history (default-to (list) (map-get? transfer-history token-id))))
    (map-set transfer-history token-id 
      (unwrap-panic (as-max-len? (append current-history { from: from, to: to, timestamp: block-height }) u10)))
  )
)

;; Public Functions

(define-public (set-admin (new-admin principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (var-set admin new-admin)
    (ok true)
  )
)

(define-public (pause-contract)
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (var-set contract-paused true)
    (ok true)
  )
)

(define-public (unpause-contract)
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (var-set contract-paused false)
    (ok true)
  )
)

(define-public (set-royalty-recipient (new-recipient principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (var-set royalty-recipient new-recipient)
    (ok true)
  )
)

(define-public (set-royalty-percent (new-percent uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (<= new-percent MAX-ROYALTY-PERCENT) (err ERR-ROYALTY-TOO-HIGH))
    (var-set royalty-percent new-percent)
    (ok true)
  )
)

(define-public (mint 
  (recipient principal) 
  (serial (string-ascii 64)) 
  (model (string-ascii 64))
  (manufacturer (string-ascii 128))
  (purchase-date uint)
  (description (string-utf8 256))
  (image-uri (optional (string-ascii 256))))
  (begin
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED))
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED)) ;; Assume admin mints initially
    (asserts! (<= (len description) MAX-METADATA-LEN) (err ERR-INVALID-METADATA))
    (let ((token-id (+ (var-get last-token-id) u1)))
      (asserts! (is-none (map-get? token-owners token-id)) (err ERR-ALREADY-MINTED))
      (try! (nft-mint? device-nft token-id recipient))
      (map-set token-owners token-id recipient)
      (map-set token-metadata token-id 
        {
          serial-number: serial,
          model: model,
          manufacturer: manufacturer,
          purchase-date: purchase-date,
          description: description,
          image-uri: image-uri
        }
      )
      (var-set last-token-id token-id)
      (print { event: "mint", token-id: token-id, recipient: recipient })
      (ok token-id)
    )
  )
)

(define-public (transfer (token-id uint) (sender principal) (recipient principal))
  (begin
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED))
    (asserts! (has-permission token-id tx-sender) (err ERR-INSUFFICIENT-PERMISSION))
    (asserts! (not (is-eq recipient sender)) (err ERR-INVALID-RECIPIENT))
    (asserts! (is-some (map-get? token-owners token-id)) (err ERR-TOKEN-NOT-FOUND))
    (try! (nft-transfer? device-nft token-id sender recipient))
    (map-set token-owners token-id recipient)
    (map-delete token-approvals token-id)
    (update-transfer-history token-id sender recipient)
    (print { event: "transfer", token-id: token-id, from: sender, to: recipient })
    (ok true)
  )
)

(define-public (approve (token-id uint) (operator principal))
  (begin
    (asserts! (is-owner token-id tx-sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none (map-get? token-approvals token-id)) (err ERR-APPROVAL-EXISTS))
    (map-set token-approvals token-id (some operator))
    (print { event: "approve", token-id: token-id, operator: operator })
    (ok true)
  )
)

(define-public (revoke-approval (token-id uint))
  (begin
    (asserts! (is-owner token-id tx-sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-some (map-get? token-approvals token-id)) (err ERR-NO-APPROVAL))
    (map-delete token-approvals token-id)
    (print { event: "revoke-approval", token-id: token-id })
    (ok true)
  )
)

(define-public (burn (token-id uint))
  (begin
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED))
    (asserts! (is-owner token-id tx-sender) (err ERR-NOT-AUTHORIZED))
    (try! (nft-burn? device-nft token-id tx-sender))
    (map-delete token-owners token-id)
    (map-delete token-metadata token-id)
    (map-delete token-approvals token-id)
    (map-set burn-history token-id { burner: tx-sender, timestamp: block-height })
    (print { event: "burn", token-id: token-id, burner: tx-sender })
    (ok true)
  )
)

(define-public (set-token-royalty (token-id uint) (recipient principal) (percent uint))
  (begin
    (asserts! (is-owner token-id tx-sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (<= percent MAX-ROYALTY-PERCENT) (err ERR-ROYALTY-TOO-HIGH))
    (map-set token-royalties token-id { recipient: recipient, percent: percent })
    (ok true)
  )
)

;; Read-Only Functions

(define-read-only (get-owner (token-id uint))
  (ok (map-get? token-owners token-id))
)

(define-read-only (get-metadata (token-id uint))
  (map-get? token-metadata token-id)
)

(define-read-only (get-approval (token-id uint))
  (map-get? token-approvals token-id)
)

(define-read-only (get-transfer-history (token-id uint))
  (map-get? transfer-history token-id)
)

(define-read-only (get-burn-history (token-id uint))
  (map-get? burn-history token-id)
)

(define-read-only (get-royalty-info (token-id uint))
  (or (map-get? token-royalties token-id) { recipient: (var-get royalty-recipient), percent: (var-get royalty-percent) })
)

(define-read-only (get-last-token-id)
  (ok (var-get last-token-id))
)

(define-read-only (is-paused)
  (var-get contract-paused)
)

(define-read-only (get-admin)
  (ok (var-get admin))
)