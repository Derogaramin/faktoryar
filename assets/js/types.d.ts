/**
 * فاکتوریار — تعاریف نوع TypeScript (JSDoc-based)
 * v1.8.2: افزودن type definitions برای IDE support
 */

/**
 * @typedef {Object} Document
 * @property {string} id
 * @property {string} type - sale|purchase|sale_return|purchase_return|proforma
 * @property {string} date - تاریخ شمسی YYYY/MM/DD
 * @property {string} docNumber
 * @property {string} partyId
 * @property {string} partyName
 * @property {string} warehouseId
 * @property {string} status - draft|confirmed|cancelled
 * @property {boolean} locked
 * @property {Object} calc - {total, totalNet, totalVat, totalDiscount}
 * @property {Array} items
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @typedef {Object} Movement
 * @property {string} id
 * @property {string} type - purchase|sale|production_in|production_out|receipt|issue|adjustment
 * @property {string} date
 * @property {string} productId
 * @property {string} warehouseId
 * @property {number} qty
 * @property {number} unitCost
 * @property {number} amount
 * @property {string} refType
 * @property {string} refId
 * @property {string} docNumber
 */

/**
 * @typedef {Object} User
 * @property {string} id
 * @property {string} username
 * @property {string} name
 * @property {string} role - admin|accountant|warehouse|sales|viewer
 * @property {string} pinHash
 * @property {boolean} active
 * @property {string} lastLogin
 */

/**
 * @typedef {Object} Settings
 * @property {Object} security - {activeUserId, requireLogin, lockMinutes}
 * @property {Object} server - {url, apiKey, deviceId, net, auth}
 * @property {Object} fiscal - {year, lockUntil}
 * @property {Object} messaging - {sms, email, templates, triggers}
 */

export {};
