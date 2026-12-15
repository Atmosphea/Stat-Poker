# Hollow Knight adapter (experimental)
`userN.dat`: the 22-byte BinaryFormatter header, a 7-bit length-prefixed base64 string, a trailing 0x0B. Base64-decode, AES-256-ECB with the published key `UKu52ePUBwetZ9wNX88o54dnfKRu0T1l`, strip PKCS7, parse JSON. Every numeric `playerData` field is a stat (booleans skipped); `playTime` (seconds) becomes hours.
- **Unconfirmed from a real file:** the header bytes and the trailing byte follow the community save-editor notes. No real `user1.dat` was available.
