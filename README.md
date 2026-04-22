# ChefMind - Sistema de Recetas Inteligentes basado en Microservicios

## Descripción

ChefMind es una aplicación basada en arquitectura de microservicios que permite analizar imágenes de alimentos, detectar ingredientes mediante inteligencia artificial y generar recetas personalizadas adaptadas al contexto del usuario.

El sistema está diseñado con comunicación asíncrona mediante RabbitMQ, permitiendo desacoplamiento, escalabilidad y resiliencia.

---

## Arquitectura

El sistema está compuesto por los siguientes microservicios:

- API Gateway: punto de entrada HTTP
- Servicio LLM: procesamiento de IA (Gemini + Ollama)
- Servicio BD: gestión de usuarios e historial (MongoDB)
- Servicio Clima: obtención de condiciones meteorológicas
- Servicio Mapas: búsqueda de supermercados cercanos
- RabbitMQ: sistema de mensajería

---

## Comunicación

Se utiliza RabbitMQ con patrón request/reply.

Colas principales:

- peticiones_llm
- gestion_usuarios
- peticiones_clima
- peticiones_mapas
- guardar_historial
- gestion_historial
- peticiones_llm_dlq

---

## Inteligencia Artificial

- Gemini API: detección de ingredientes en imágenes
- Ollama: generación de recetas

Incluye fallback en caso de error.

---

## Funcionalidades

- Registro y autenticación
- Análisis de imágenes
- Detección de ingredientes
- Generación de recetas
- Adaptación al clima
- Historial
- Traducción
- Supermercados cercanos

---

## Resiliencia

- Reintentos automáticos
- Dead Letter Queue (DLQ)
- Manejo de errores distribuido

---

## Monitorización

- /health
- /metrics
- /api/monitor

---

## Endpoints

- POST /api/auth/register
- POST /api/auth/login
- POST /api/chef/analyze
- GET /api/history
- GET /health
- GET /api/monitor

---

## Ejecución

1. docker compose up -d

2. Ejecutar servicios:

node api_gateway/index.js  
node servicio_llm/index.js  
node servicio_bd/index.js  
node servicio_clima/index.js  
node servicio_mapas/index.js  

3. http://localhost:3000

---

## Tecnologías

Node.js, Express, RabbitMQ, MongoDB, Gemini API, Ollama

---

## Conclusión

Arquitectura distribuida, resiliente, basada en eventos, con integración de IA.
