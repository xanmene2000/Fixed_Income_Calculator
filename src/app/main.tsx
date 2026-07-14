import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.js'
import { verificarContrato } from './engine/contrato.js'
import './estilos.css'

// Falha alto no boot se o motor mudar de convenção (fração vs pontos percentuais).
// Um número 100× errado numa calculadora de dinheiro não pode depender de alguém
// lembrar de rodar a suíte de testes.
verificarContrato()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
