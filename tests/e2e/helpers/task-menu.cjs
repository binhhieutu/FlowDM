'use strict';
async function openTaskMenu(row) {
  if (await row.locator('.task-menu').getAttribute('open') === null) await row.locator('summary').click();
}
module.exports = { openTaskMenu };
