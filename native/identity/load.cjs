"use strict"

module.exports = require("../load-addon.cjs").loadAddon("identity", () => require("./index.js"))
