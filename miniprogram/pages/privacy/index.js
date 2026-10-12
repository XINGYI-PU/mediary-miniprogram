const i18n = require('../../utils/i18n');
Page({
  data: i18n.data(),
  onShow() {
    i18n.sync(this, '隐私与数据说明');
  },
});
