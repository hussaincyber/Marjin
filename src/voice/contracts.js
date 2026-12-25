class ISpeechToTextEngine {
  async initialize() { throw new Error("ISpeechToTextEngine.initialize is not implemented"); }
  async startSession() { throw new Error("ISpeechToTextEngine.startSession is not implemented"); }
  async pushAudio() { throw new Error("ISpeechToTextEngine.pushAudio is not implemented"); }
  async stopSession() { throw new Error("ISpeechToTextEngine.stopSession is not implemented"); }
  async cancel() { throw new Error("ISpeechToTextEngine.cancel is not implemented"); }
  async dispose() { throw new Error("ISpeechToTextEngine.dispose is not implemented"); }
}

class ITextToSpeechEngine {
  async initialize() { throw new Error("ITextToSpeechEngine.initialize is not implemented"); }
  async synthesize() { throw new Error("ITextToSpeechEngine.synthesize is not implemented"); }
  async audition() { throw new Error("ITextToSpeechEngine.audition is not implemented"); }
  async stop() { throw new Error("ITextToSpeechEngine.stop is not implemented"); }
  async dispose() { throw new Error("ITextToSpeechEngine.dispose is not implemented"); }
}

module.exports = { ISpeechToTextEngine, ITextToSpeechEngine };
