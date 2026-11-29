
const MayaSandboxProvider = require('./MayaSandboxProvider');
const SandboxTestProvider = require('./SandboxTestProvider');

class PaymentProviderFactory {
  static create(providerName = 'maya') {
    if (providerName === 'sandbox_test') {
      return new SandboxTestProvider();
    }
    return new MayaSandboxProvider();
  }
}

module.exports = PaymentProviderFactory;