package executor

import tosunauth "github.com/tanguc/tosun-gateway/v8/sdk/tosun/auth"

// ForAPIKey binds configuration once after credential selection. Value receivers
// copy executor configuration while preserving shared transport/session stores.
func (e CodexExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e ClaudeExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e GeminiExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e GeminiVertexExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e OpenAICompatExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e MetaExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e XAIExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	e.cfg = e.cfg.ForAPIKey()
	return &e
}

func (e CodexWebsocketsExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	if e.CodexExecutor != nil {
		e.CodexExecutor = e.CodexExecutor.ForAPIKey().(*CodexExecutor)
	}
	return &e
}

func (e XAIWebsocketsExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	if e.XAIExecutor != nil {
		e.XAIExecutor = e.XAIExecutor.ForAPIKey().(*XAIExecutor)
	}
	return &e
}

func (e CodexAutoExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	if e.httpExec != nil {
		e.httpExec = e.httpExec.ForAPIKey().(*CodexExecutor)
	}
	if e.wsExec != nil {
		e.wsExec = e.wsExec.ForAPIKey().(*CodexWebsocketsExecutor)
	}
	return &e
}

func (e XAIAutoExecutor) ForAPIKey() tosunauth.ProviderExecutor {
	if e.httpExec != nil {
		e.httpExec = e.httpExec.ForAPIKey().(*XAIExecutor)
	}
	if e.wsExec != nil {
		e.wsExec = e.wsExec.ForAPIKey().(*XAIWebsocketsExecutor)
	}
	return &e
}
