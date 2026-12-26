# StellarKit API 🚀

<p align="center">
  <a href="README.md">English 🇺🇸</a> | <a href="README.fr.md">Français 🇫🇷</a> | <b>Español 🇪🇸</b>
</p>

> **Nota de traducción:** Este documento es una traducción del README en inglés en el commit `b40290c`. El [README en inglés](README.md) es el documento autoritativo. Si hay discrepancias, el inglés prevalece.

---

> Una API REST de utilidad para desarrolladores en la blockchain Stellar — construida con Express.js y el SDK oficial de Stellar.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![Stellar](https://img.shields.io/badge/Stellar-SDK-blue)](https://stellar.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

## ¿Qué es StellarKit API?

StellarKit API es un envoltorio de la API Horizon de Stellar, construido con Express.js y la biblioteca oficial `@stellar/stellar-sdk`. Normaliza las respuestas de Horizon, proporciona una estructura REST limpia y añade endpoints de conveniencia para los flujos de trabajo más comunes de los desarrolladores de Stellar.

Este proyecto es ideal para:

- Desarrolladores web y móviles que construyen sobre Stellar
- Servicios del lado del servidor que consumen datos de cuentas y transacciones de Stellar
- Proveedores de billeteras que necesitan estimación de tarifas confiable y resúmenes de cuenta
- Aplicaciones que requieren respuestas API tipadas mediante definiciones TypeScript incluidas

## Características Principales

- 🌐 **Estado de la red y salud del ledger**
- 💰 **Estimación dinámica de tarifas** para precios óptimos de transacciones
- 👥 **Agregación de detalles de cuenta** incluyendo saldos, firmantes y umbrales
- 📜 **Historial de transacciones paginado** e historial de operaciones por cuenta
- 🪙 **Búsqueda de metadatos de activos** y búsqueda de emisores
- 🚫 **Middleware de seguridad integrado** con limitación de tasa, cabeceras helmet, CORS y HPP
- 🧪 **Cobertura de tests** usando Jest y Supertest
- 📦 **Tipos TypeScript incluidos** para integración segura en proyectos TypeScript

## Documentación

- [Getting Started Guide](docs/getting-started.md) — Configura el proyecto y realiza tus primeras llamadas a la API
- [Stellar Concepts Guide](docs/stellar-concepts.md) — Mapea conceptos de Stellar a endpoints de StellarKit
- [SEP Integration Guide](docs/sep-integration.md) — Flujos SEP-10, SEP-24 y SEP-31 con StellarKit
- [Anchor Integration Guide](docs/anchor-integration.md) — Flujo completo de integración de anchor
- [Soroban Integration Guide](docs/soroban-integration.md) — Flujo de extremo a extremo para contratos Soroban
- [Code Patterns Guide](docs/code-patterns.md) — Patrones requeridos para nuevos endpoints
- [Soroban Endpoints Guide](docs/soroban.md) — Endpoints de contratos Soroban
- [Production Deployment Guide](docs/deployment.md) — Despliegue en producción
- [API Design Guidelines](docs/api-design.md) — Convenciones de diseño y patrones de respuesta
- [Response Format Guide](docs/response-format.md) — Envelopes de respuesta estándar y formatos de datos
- [Advanced Pagination Patterns](docs/pagination-patterns.md) — Paginación secuencial, paralela y streaming
- [Amounts and Precision Guide](docs/amounts-and-precision.md) — Por qué los montos son cadenas de siete decimales
- [Streaming Guide](docs/streaming.md) — Endpoints de streaming SSE y WebSocket
- [Webhooks Guide](docs/webhooks.md) — Registro de webhooks, eventos y verificación de firmas
- [Webhook Security Guide](docs/webhook-security.md) — Verificación de firmas HMAC-SHA256
- [Batch Endpoints Guide](docs/batch-endpoints.md) — APIs de batch
- [DEX Endpoints Guide](docs/dex-endpoints.md) — Los seis endpoints DEX con ejemplos curl
- [DeFi Workflows Guide](docs/defi-guide.md) — Construcción de apps DeFi con StellarKit
- [Compliance Endpoints Guide](docs/compliance-endpoints.md) — Endpoints de cumplimiento y riesgo
- [Network Endpoints Guide](docs/network-endpoints.md) — Endpoints de red y tarifas
- [Caching Strategy](docs/caching-strategy.md) — TTLs de caché por endpoint
- [Logging Guide](docs/logging.md) — Niveles de log y campos estructurados
- [Error Reference](docs/error-reference.md) — Todos los tipos de error y correcciones sugeridas
- [Error Codes](docs/error-codes.md) — Referencia de códigos de estado HTTP
- [Account Endpoints Guide](docs/account-endpoints.md) — Endpoints de cuenta agrupados por caso de uso
- [Rate Limiting](docs/rate-limiting.md) — Límites predeterminados y estrategias de reintentos
- [FAQ](FAQ.md) — Preguntas frecuentes sobre configuración y contribución
- [Analytics Endpoints Guide](docs/analytics-endpoints.md) — Endpoints de analíticas de cuenta

## Referencia de API

### Red

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/` | Lista los endpoints de la API disponibles | — |
| GET | `/health` | Verificación de estado del servicio | — |
| GET | `/health/live` | Sonda de vivacidad (siempre 200, sin llamadas upstream) | — |
| GET | `/health/ready` | Sonda de preparación (200 cuando la sonda de Horizon está fresca, 503 en caso contrario) | — |
| GET | `/network-status` | Último ledger, tarifas e información del protocolo | `fresh` |
| GET | `/network-status/:sequence` | Datos normalizados de un ledger cerrado (caché de una hora) | `sequence` |
| GET | `/network/ledger-timing` | Analiza la consistencia del tiempo de cierre del ledger | — |
| GET | `/network/ledgers/:sequence/transactions` | Transacciones de un ledger cerrado (caché de una hora) | `limit`, `order`, `cursor`, `includeFailed`, `fresh` |
| GET | `/network/validators` | Lista de validadores actual agrupada por organización | `fresh` |
| GET | `/network/validator-quorum` | Estado actual de salud del quorum | `fresh` |
| GET | `/network/base-fee` | Tarifa base actual de la red en stroops y XLM | `fresh` |
| GET | `/network/fee-percentiles` | Percentiles de distribución de tarifas de la actividad reciente | `fresh` |
| GET | `/network/soroban-stats` | Participación de Soroban en las últimas 24h de operaciones, recuento de invocaciones e ingresos de tarifas Soroban | `fresh` |

### Tarifas

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/fee-estimate` | Niveles de tarifa para envío de transacciones | `operations`, `fresh` |
| GET | `/fee-estimate/surge-status` | Detección de picos de tarifas y recomendaciones | `fresh` |
| GET | `/fee-estimate/trends` | Análisis de tendencias de tarifas en los últimos 50 ledgers (promedio, mínimo, máximo, dirección de tendencia y recomendación) | `fresh` |

### Cuenta

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/account/:id` | Detalles de cuenta, saldos, desglose de reservas | — |
| GET | `/account/:id/age` | Edad de la cuenta y métricas de longevidad | — |
| GET | `/account/:id/balances` | Saldos de XLM y activos | `native`, `assets` |
| GET | `/account/:id/native-balance` | Solo el saldo nativo de XLM | — |
| GET | `/account/:id/asset-balance/:assetCode/:assetIssuer` | Saldo para una línea de confianza de activo específica | — |
| GET | `/account/:id/sequence` | Número de secuencia actual | — |
| GET | `/account/:id/trustlines` | Líneas de confianza con metadatos de activos TOML resueltos | `assetCode`, `sponsored` |
| GET | `/account/:id/trustline-history` | Eventos del ciclo de vida de líneas de confianza (creada, eliminada, límite actualizado, autorizada, desautorizada, autorizada para mantener responsabilidades) | `type`, `asset`, `limit`, `order`, `cursor` |
| GET | `/account/:id/payments` | Operaciones de pago y create_account | `limit`, `order`, `cursor`, `assetCode`, `assetIssuer` |
| GET | `/account/:id/funding-history` | Fuentes de financiamiento de la cuenta con remitente, monto, activo y timestamp | — |
| GET | `/account/:id/trades` | Operaciones DEX para la cuenta | `limit`, `order`, `cursor`, `fresh` |
| GET | `/account/:id/offers` | Ofertas DEX abiertas para una cuenta | `limit`, `cursor` |
| GET | `/account/:id/offers-summary` | Totales de ofertas abiertas por activo (bloqueadas en venta, comprometidas en compra) y edad de la oferta más antigua; en caché | `fresh` |
| GET | `/account/:id/offer-history` | Operaciones históricas de ofertas | `limit`, `order`, `cursor` |
| GET | `/account/:id/analytics` | Analíticas de actividad de la cuenta: frecuencia de transacciones, timestamps de primer/último visto y promedio de transacciones por día | — |
| GET | `/account/:id/transaction-count` | Recuento total de transacciones, timestamps de primera y última transacción | — |
| GET | `/account/:id/inactivity` | Días desde la última transacción y estado | — |
| GET | `/account/:id/funding-history` | Fuentes de financiamiento inicial ordenadas por monto descendente | — |
| GET | `/account/:id/volume` | Volumen de transacciones por activo en un período de tiempo (predeterminado: 30 días, máx: 90 días) | `days` (predeterminado: 30, máx: 90) |
| GET | `/account/:id/portfolio` | Instantánea financiera completa: XLM, activos con precios DEX, valor total en XLM, ofertas abiertas, posiciones LP | `fresh` |
| GET | `/account/:id/token-holdings` | Saldos de activos no nativos con metadatos TOML resueltos (nombre, descripción, imagen) | `fresh` |
| GET | `/account/:id/historical-balances` | Instantáneas de saldo a lo largo del tiempo reconstruidas desde historial de pagos y operaciones | `asset`, `interval`, `limit` |
| GET | `/account/:id/asset-diversity` | Concentración del portafolio (HHI) con nivel de diversidad y desglose por activo | `fresh` |
| GET | `/account/:id/liquidity-contribution` | Contribuciones agregadas a pools de liquidez: valor depositado, valor actual, tarifas ganadas | `fresh` |
| GET | `/account/:id/risk-score` | Puntaje de riesgo calculado y factores contribuyentes | — |
| GET | `/account/:id/fee-spending` | Tarifas de red pagadas, desglosadas por tipo de operación | `days` (predeterminado: 30, máx: 90) |
| GET | `/account/:id/smart-contract-interactions` | Llamadas a contratos Soroban (contractId, función, timestamp, éxito) | `limit`, `cursor` |
| GET | `/account/:id/freeze-status/:assetCode/:assetIssuer` | Verificar si un activo está congelado en una cuenta | — |
| GET | `/account/:id/can-receive/:assetCode/:assetIssuer` | Verificar si una cuenta puede recibir un activo específico | — |
| GET | `/account/:id/receive-capacity` | Capacidad de recepción restante por activo mantenido antes de su límite de línea de confianza (absoluto y porcentual) | — |
| GET | `/account/:id/balance-velocity` | Cambio de saldo de XLM en ventanas de 24h/7d/30d, con señal cuando la tasa de 24h supera la media histórica en 2σ | — |
| GET | `/account/:id/signers` | Firmantes de la cuenta, sus pesos y configuración de umbral | — |
| GET | `/account/:id/subentry-health` | Uso de subentradas y capacidad restante | — |
| GET | `/account/:id/sponsorship` | Relaciones de patrocinio para la cuenta — devuelve entradas patrocinadas brutas y cuentas que esta cuenta está patrocinando. **Preferir `/sponsorships` para nuevas integraciones.** Nota: ambos endpoints se consolidarán en una versión futura (ver issue #19). | — |
| GET | `/account/:id/sponsorships` | **Preferido.** Resumen de patrocinio tipado con arrays `sponsoredBy` y `sponsoring`; cada entrada incluye `type`, `address`, `sponsor` y `reserveAmount`. Más estructurado que `/sponsorship`. Nota: se consolidará con `/sponsorship` en una versión futura (ver issue #19). | — |
| GET | `/account/:id/claimable-balances/eligible` | Evalúa cada saldo reclamable donde la cuenta es un reclamante y los categoriza como elegible, aún no reclamable o vencido. Ver la sección [Saldos Reclamables](#entendiendo-los-saldos-reclamables) para detalles. | `limit`, `cursor`, `order`, `fresh` |
| GET | `/account/:id/pool-positions` | Posiciones en pools de liquidez y valores de participación | — |
| GET | `/account/:id/liquidity-contribution` | Contribuciones a pools de liquidez por pool y totales por activo (en caché) | `fresh` |
| GET | `/account/:id/pending-effects` | Operaciones enviadas que aún no han producido efectos confirmados (nunca en caché) | — |
| GET | `/account/:id/historical-balances` | Instantáneas de saldo a lo largo del tiempo reconstruidas desde historial de pagos y operaciones | `asset` (`CODE:ISSUER`, predeterminado XLM), `resolution` (`7d`\|`30d`, predeterminado `7d`) |
| GET | `/account/:id/counterparties` | Contrapartes de pago frecuentes | — |
| GET | `/account/:id/payment-counterparty-risk` | Principales contrapartes de pago por txCount con nivel de riesgo (`low`/`medium`/`high`) y factores de riesgo para cada una | `limit` (predeterminado 10, máx 20) |
| GET | `/account/:id/counterparty-summary` | Totales por contraparte enviados/recibidos, posición neta, primera/última interacción y txCount, ordenados por txCount | `limit` (predeterminado 20, máx 100) |
| GET | `/account/:id/largest-transactions` | Transacciones que movieron más XLM, ordenadas por totalValueXLM descendente | `direction` (`sent`\|`received`\|`both`, predeterminado `both`), `limit` (predeterminado 10, máx 50) |
| GET | `/account/:id/transactions/search` | Buscar transacciones por contenido de memo | `memo`, `memo_type`, `limit`, `cursor`, `order` |
| POST | `/account/:id/multisig-plan` | Combinaciones de firmantes para cada umbral | Cuerpo: `availableSigners` |

### Transacciones

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/transactions/:id` | Historial de transacciones paginado para una cuenta | `limit`, `order`, `cursor` |
| GET | `/transactions/:id/operations` | Historial de operaciones paginado para una cuenta | `limit`, `order`, `cursor` |
| POST | `/transactions/batch-status` | Verificar el estado de confirmación de múltiples hashes de transacciones | Cuerpo: `hashes` (máx 20) |

### Activo

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/asset/:code/:issuer` | Metadatos y estadísticas del activo | `fresh` |
| GET | `/asset/:code/:issuer/holders` | Cuentas que tienen un activo, paginadas | `limit`, `order`, `cursor` |
| GET | `/asset/:code/:issuer/holders/snapshot` | Exporta todos los titulares de un activo en NDJSON o CSV (emisor excluido, balances de siete decimales) | `format`, `minBalance`, `cursor` |
| GET | `/asset/:code/:issuer/distribution` | Concentración de titulares y coeficiente de Gini | — |
| GET | `/asset/:code/:issuer/supply` | Desglose de suministro total, circulante y bloqueado | — |
| GET | `/asset/:code/:issuer/verify` | Verificar emisor mediante flags, home_domain y stellar.toml | — |
| GET | `/asset/:code/:issuer/issuance-history` | Serie temporal de cambios de suministro en un período especificado | `resolution` (7d, 30d, 90d) |
| GET | `/asset/search` | Buscar activos por código en todos los emisores | `code`, `limit` |

### DEX

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/dex/price/:sellAsset/:buyAsset` | Tasa de cambio efectiva mediante la mejor ruta DEX | `amount` |
| GET | `/dex/best-path/:sourceAsset/:destAsset` | Ruta de conversión óptima con tasa estimada, deslizamiento y saltos | `amount` |
| GET | `/dex/spread/:sellAsset/:buyAsset` | Diferencial bid-ask para un par de trading | — |
| GET | `/dex/depth/:sellAsset/:buyAsset` | Análisis de profundidad completo del libro de órdenes | — |
| GET | `/dex/order-book-depth/:sellAsset/:buyAsset` | Niveles del libro de órdenes con volúmenes acumulados y diferencial | `depth` |
| GET | `/dex/imbalance/:sellAsset/:buyAsset` | Detección de desequilibrio de presión de compra/venta | — |
| GET | `/dex/liquidity-concentration/:baseAsset/:counterAsset` | Porcentaje de volumen bid y ask dentro del 1%, 2% y 5% del precio medio (caché 30 s) | `fresh` |
| GET | `/dex/arbitrage/:assetCode/:assetIssuer` | Descubrimiento de rutas de arbitraje circular | — |
| GET | `/dex/top-markets` | Mejores mercados clasificados por actividad de trading reciente | `limit` |
| GET | `/dex/volume-leaders` | Principales activos clasificados por volumen de trading de 24h contra XLM (caché 5 min) | `limit` (predeterminado 10, máx 50) |
| GET | `/dex/pool-share-value/:poolId/:shares` | Calcular el valor equivalente de participaciones en el pool en ambos activos de reserva | — |

### Pools de Liquidez

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/liquidity-pools` | Listar pools de liquidez con reservas normalizadas, tarifas, participaciones y metadatos de líneas de confianza | `limit`, `cursor`, `page`, `order`, `fresh` |
| GET | `/liquidity-pools/:id` | Detalles del pool en vivo desde Horizon (reservas, tarifa, participaciones) | — |
| GET | `/liquidity-pools/:id/profitability` | Ingresos de tarifas anualizados estimados | — |
| GET | `/liquidity-pools/:id/reserve-ratio` | Ratio de reservas y desviación de la igualdad | — |

### Saldos Reclamables

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/claimable-balances/:id/evaluate/:accountId` | Evaluar la reclamabilidad para una cuenta específica | — |

### Streaming

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| WS | `/stream/ledgers` | Actualizaciones de ledger en tiempo real vía WebSocket | — |
| GET | `/stream/transactions/:id` | Transacciones de cuenta en vivo vía SSE | — |
| GET | `/stream/payments/:id` | Eventos de pago en vivo vía SSE | — |

### Stellar TOML

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/stellar-toml/:domain` | Obtener y analizar stellar.toml para un dominio | — |

### Utilidades

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/utils/friendbot/:accountId` | Financiar una cuenta de testnet vía Friendbot | — |
| GET | `/utils/convert` | Convertir entre XLM y stroops | `xlm` o `stroops` |
| GET | `/utils/validate-account` | Validar el formato de una clave pública Stellar | `id` |
| GET | `/utils/validate-asset` | Validar el formato de un código de activo Stellar | `code` |
| GET | `/utils/memo` | Decodificar un memo en bruto de Horizon | `type`, `value` |
| GET | `/utils/base64` | Codificar o decodificar cadenas Base64 | `encode` o `decode` |
| GET | `/utils/ledger-date` | Estimar la fecha de cierre para una secuencia de ledger | `sequence` |
| GET | `/utils/keypair` | Generar un par de claves de testnet aleatorio | — |
| POST | `/utils/decode-xdr` | Decodificar un envelope XDR de transacción a JSON | Cuerpo: `xdr` |
| POST | `/utils/decode-transaction` | Desglose legible de la transacción (tarifa, fuente, secuencia, límites de tiempo, memo, operaciones) | Cuerpo: `xdr` |

### Caché

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ---------------------- |
| GET | `/cache/stats` | Estadísticas de tasa de aciertos y rendimiento de la caché | — |

## Contratos Inteligentes Soroban

Soroban es la plataforma de contratos inteligentes de Stellar para ejecutar contratos WebAssembly (WASM) en el ledger de Stellar. Difiere de las operaciones tradicionales de Stellar porque permite a los desarrolladores ejecutar lógica de contrato programable, en lugar de solo enviar pagos, actualizaciones de líneas de confianza, configuraciones de cuenta y otras operaciones de ledger integradas.

Un contrato Soroban se referencia mediante un **ID de contrato**, que es la dirección utilizada para invocar el contrato después de su despliegue. El **hash WASM** del contrato es el resumen del binario del contrato compilado e identifica de forma única el código del contrato almacenado y ejecutado en la red.

StellarKit API admite la inspección de contratos Soroban a través de tres endpoints: `GET /soroban/contract/:id` busca los detalles del contrato por ID de contrato, incluyendo el hash WASM asociado y los metadatos del ledger, `GET /soroban/contract/:id/storage` devuelve las entradas de almacenamiento de instancia del contrato, y `GET /soroban/contract/:id/functions` devuelve los nombres de funciones exportadas, tipos de parámetros y tipos de retorno analizados desde el ABI del contrato. Juntos facilitan la combinación de flujos de trabajo tradicionales de cuentas Stellar con interacciones de contratos Soroban.

| Método | Ruta | Descripción | Parámetros de consulta |
| ------ | ---- | ----------- | ------------ |
| GET | `/soroban/contract/:id/storage/entry` | Lee una entrada de almacenamiento persistente, temporal o de instancia por clave | `keyType`, `key`, `durability`, `fresh` |

Consulta [docs/soroban.md](docs/soroban.md) para un recorrido completo con ejemplos curl y respuestas de muestra.

## Recursos Adicionales de Soroban

- [docs/sep-integration.md](docs/sep-integration.md) — Autenticación SEP-10, transferencias alojadas SEP-24 y flujos de pago transfronterizo SEP-31 usando StellarKit.
- [docs/soroban.md](docs/soroban.md) — Endpoints de contratos Soroban: qué es Soroban, cómo funcionan los IDs de contratos e inspección de contratos desplegados.
- [docs/account-endpoints.md](docs/account-endpoints.md) — Endpoints de cuenta agrupados por caso de uso con ejemplos curl para cada endpoint.
- [docs/webhooks.md](docs/webhooks.md) — Registro de webhooks, eventos, payloads, verificación de firmas, reintentos y cancelación de registro.
- [docs/webhook-security.md](docs/webhook-security.md) — Verificación de firmas de entrega HMAC-SHA256 (Node.js/Python/Go), manejo de firmas inválidas, almacenamiento seguro de secretos y rotación con el patrón de secreto dual.
- [docs/webhook-implementation.md](docs/webhook-implementation.md) — Construcción de un receptor de webhooks en Node.js/Express: captura de cuerpo sin procesar, verificación HMAC, temporización de respuesta 200, idempotencia y manejo de errores.
- [docs/batch-endpoints.md](docs/batch-endpoints.md) — APIs de batch, límites de dirección/hash, errores por entrada y cuándo usar batch frente a individual.

## Estructura del Proyecto

### Core Files

- `src/index.js` — punto de entrada de la aplicación
- `src/websocket.js` — helper de WebSocket para datos de streaming de Stellar
- `src/config/` — configuración de red Stellar y ajustes de TTL de caché
- `src/routes/` — manejadores de rutas Express (21 archivos)
- `src/services/` — servicios de caché, métricas, entrega de webhooks y sondeo de eventos de contratos
- `src/utils/` — helpers compartidos para formateo, validación, almacenamiento en caché y formación de respuestas
- `src/middleware/` — autenticación de clave API, validación, manejo de errores, limitación de tasa, saneamiento y registro de solicitudes
- `tests/` — más de 170 archivos de test organizados en tests unitarios a nivel raíz más subdirectorios
- `types/index.d.ts` — definiciones de tipos TypeScript exportadas
- `docs/` — guías detalladas para despliegue, webhooks, Soroban, streaming y más
- `examples/` — scripts de demostración ejecutables
- `scripts/` — scripts de utilidad para desarrolladores
- `sdk/` — cliente SDK TypeScript
- `.github/` — flujo de trabajo de CI de GitHub Actions y plantilla de pull request

### src/routes/ — Express Route Handlers

Contiene implementaciones de endpoints (21 archivos de rutas). Todas las rutas importan la instancia del servidor Horizon compartida desde `src/config/stellar.js` para garantizar una configuración coherente del SDK en toda la aplicación.

### src/utils/ — Utility Helpers (30 Files)

Helpers compartidos para formateo, validación, caché y formación de respuestas.

| Archivo | Propósito |
|---------|-----------|
| `response.js` | Envuelve datos en envelopes de respuesta JSON de éxito consistentes con metadatos. |
| `validators.js` | Validadores de parámetros de consulta e ID de cuenta para paginación, códigos de activos y direcciones Stellar. |
| `errors.js` | Detecta y traduce errores de tiempo de espera de Horizon y proporciona mensajes amigables. |
| `StellarKitError.js` | Clase de error personalizada para manejo consistente de errores con estado HTTP, tipo, detalle y sugerencias. |
| `cache.js` | Crea instancias NodeCache compartidas para estado de red, estimaciones de tarifas y dependencias de contratos. |
| `logger.js` | Logger estructurado basado en Pino con redacción automática de campos sensibles y verbosidad basada en entorno. |
| `horizonErrors.js` | Proporciona traducciones en inglés simple para códigos de error comunes de Horizon. |
| `horizonHealth.js` | Hace ping a Horizon y devuelve el estado de conectividad (ok/degraded/unreachable) para verificaciones de estado. |
| `horizonStatusMapper.js` | Mapea códigos de resultado de Horizon a códigos de estado HTTP correspondientes. |
| `formatAmount.js` | Normaliza montos de Stellar al formato de cadena de siete decimales fijos. |
| `formatBalance.js` | Formatea cadenas de saldo de Stellar con separadores de miles. |
| `formatLedgerSequence.js` | Convierte números de secuencia de ledger al formato entero consistente. |
| `formatTransaction.js` | Formatea registros de transacciones de Horizon en estructura de payload SSE limpia. |
| `parseStellarAmount.js` | Convierte stroops (la unidad más pequeña de Stellar) a cadenas XLM de siete decimales. |
| `operationFormatter.js` | Normaliza registros de operaciones de Horizon en forma de operación API consistente. |
| `toCamelCase.js` | Convierte recursivamente claves de objetos snake_case a camelCase en estructuras anidadas. |
| `memo.js` | Decodifica memos de Stellar de base64 a texto UTF-8 o hashes hexadecimales. |
| `asset.js` | Analiza cadenas de activos Stellar en formato "CODE:ISSUER" en objetos SDK Asset. |
| `assetHelpers.js` | Helpers de utilidad para detectar activos XLM nativos en diferentes formas de objetos. |

### src/middleware/ — Request Processing (17 Files)

Funciones de middleware que validan, transforman y manejan solicitudes.

| Archivo | Propósito |
|---------|-----------|
| `errorHandler.js` | Manejador de errores centralizado que formatea errores Horizon/SDK en respuestas JSON consistentes. |
| `rateLimiter.js` | Limitador de tasa Express con límites por endpoint configurables. |
| `requestLogger.js` | Registra solicitudes completadas con método, ruta, estado, ID de solicitud y tiempo de respuesta. |
| `requestId.js` | Genera o valida IDs de solicitud entrantes con fallback UUID y verificación de patrones de inyección. |
| `sanitize.js` | Recorta espacios en blanco y elimina bytes nulos de params/query; valida longitud y patrones de inyección. |
| `apiKeyAuth.js` | Middleware de autenticación de clave API opcional que valida el header X-API-Key. |
| `restrictHttpMethods.js` | Rechaza métodos HTTP no soportados (solo GET, POST, DELETE, PATCH permitidos; devuelve 405). |
| `contentTypeValidator.js` | Requiere el header Content-Type "application/json" para solicitudes POST y PATCH (rechazo 415). |
| `bodySizeLimit.js` | Aplica un tamaño máximo de cuerpo de solicitud (predeterminado 10 KB) configurable. |
| `coerceQueryParams.js` | Convierte parámetros de consulta (limit, operations, fresh) de cadenas a enteros/booleanos. |
| `normalizeAssetCode.js` | Convierte a mayúsculas el código de activo en params de ruta y de consulta para un manejo consistente. |
| `rejectDuplicateQueryParams.js` | Previene la contaminación de parámetros HTTP rechazando solicitudes con claves de consulta duplicadas. |
| `validateRouteParams.js` | Valida que los params de ruta requeridos no estén vacíos y registra manejadores de validación de params. |
| `etag.js` | Genera ETags desde cuerpos de respuesta y devuelve 304 Not Modified si el cliente If-None-Match coincide. |
| `metricsCollector.js` | Intercepta respuestas y reenvía código de estado, tiempo de respuesta y headers de caché al servicio de métricas. |
| `routeCounter.js` | Middleware de contador de solicitudes por ruta que sigue totales por patrón "METHOD /path". |
| `webhookSignatureAuth.js` | Valida firmas de webhook HMAC-SHA256 con soporte opcional de rotación de secretos. |

## Getting Started

¿Nuevo en Stellar o en esta API? Comienza con la **[Guía de Inicio](docs/getting-started.md)** para instrucciones paso a paso. También consulta el **[Glosario](docs/glossary.md)** para explicaciones de terminología específica de Stellar.

### Prerequisites

- Node.js >= 18
- npm >= 9

### Installation

```bash
git clone https://github.com/stellarkit-lab-devtools/stellarkit-api.git
cd stellarkit-api
npm install
cp .env.example .env
```

### Configuration

Abre `.env` y configura tus variables de entorno:

```env
STELLAR_NETWORK=testnet
PORT=3000
```

Los valores admitidos para `STELLAR_NETWORK` son `testnet` y `mainnet`.

### Run the API

```bash
# Desarrollo con recarga automática
npm run dev

# Producción
npm start
```

Visita `http://localhost:3000` después del inicio.

## Environment Variables Reference

| Variable | Predeterminado | Descripción | Requerida |
| -------- | -------------- | ----------- | --------- |
| `STELLAR_NETWORK` | `testnet` | Red Stellar objetivo. Valores aceptados: `testnet` o `mainnet`. Controla qué servidor Horizon se usa y bloquea endpoints exclusivos de testnet como Friendbot. | ⬜ No |
| `HORIZON_URL` | _(derivado de `STELLAR_NETWORK`)_ | Anula la URL del servidor Horizon. Cuando se omite, usa la URL pública estándar de SDF para la red seleccionada según `STELLAR_NETWORK`. | ⬜ No |
| `SOROBAN_RPC_URL` | _(solo testnet)_ | URL del servidor RPC de Soroban, utilizado por los endpoints `/soroban/*`. Predeterminado a `https://soroban-testnet.stellar.org` en testnet. Sin predeterminado en mainnet — debe establecerse para usar `/soroban/*` allí. | ⬜ No |
| `PORT` | `3000` | Puerto TCP en el que escucha el servidor Express. | ⬜ No |
| `NODE_ENV` | `development` | Entorno de ejecución. Establece `production` para habilitar el registro HTTP combinado y mensajes de error saneados. Establece `test` para suprimir la salida de consola durante las ejecuciones de test. | ⬜ No |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Duración de la ventana de limitación de tasa, en milisegundos. Ver [Limitación de Tasa](docs/rate-limiting.md). | ⬜ No |
| `RATE_LIMIT_MAX` | `100` | Número máximo de solicitudes permitidas por dirección IP por ventana de limitación de tasa. Se aplica al limitador de tasa global. | ⬜ No |
| `CACHE_TTL_MS` | `5000` | Tiempo de vida de la caché en milisegundos para los endpoints `/network-status` y `/fee-estimate`. | ⬜ No |
| `CACHE_TTL_CONTRACT_STORAGE_MS` | `15000` | Tiempo de vida de la caché en milisegundos para el endpoint `/soroban/contract/:id/storage`. | ⬜ No |
| `REQUIRE_API_KEY` | `false` | Habilita la autenticación por clave API. Cuando es verdadero, los clientes deben proporcionar una clave API válida a través del header X-API-Key. | ⬜ No |
| `API_KEYS` | _(vacío)_ | Lista separada por comas de claves API válidas. Requerida cuando REQUIRE_API_KEY=true. | ⬜ No |

> Todas las variables son opcionales — el servidor arranca con valores predeterminados razonables cuando no se establece ninguna. Establece `STELLAR_NETWORK=mainnet` explícitamente antes de desplegar en producción para evitar apuntar accidentalmente a testnet.

## Stellar Terminology

¿Nuevo en Stellar? Consulta el **[Glosario](docs/glossary.md)** para explicaciones en lenguaje sencillo de stroops, líneas de confianza, saldos reclamables, anchors, pools de liquidez y otros conceptos clave.

## Understanding Stellar Account Reserves

Stellar requiere que todas las cuentas mantengan un **saldo mínimo de XLM** para existir en el ledger. Este mecanismo disuade el spam en el ledger y garantiza que la red siga siendo eficiente.

- **Reserva Base:** La unidad fundamental de reserva en Stellar, actualmente establecida en **0.5 XLM**.
- **Reserva de Cuenta:** Para activarse, una cuenta debe tener al menos **2 reservas base** (1 XLM).
- **Reserva de Subentrada:** Cada elemento que posee una cuenta (como una línea de confianza para un nuevo activo, una oferta abierta, una entrada de datos o un firmante adicional) se llama subentrada. Cada subentrada aumenta el requisito de saldo mínimo de la cuenta en **1 reserva base** (0.5 XLM).

### Example Calculation

Si una cuenta está financiada y tiene **3 líneas de confianza**, su saldo mínimo se calcula así:

- **Base de cuenta:** 2 reservas base = 1 XLM
- **3 Líneas de confianza:** 3 subentradas × 0.5 XLM = 1.5 XLM
- **Saldo Mínimo Total:** 2.5 XLM

### Spendable Balance

El **saldo disponible** de una cuenta es la cantidad de XLM que puede transferir o gastar libremente. Se calcula como:
`Saldo Disponible = Saldo Total - Saldo Mínimo - Responsabilidades`

¡No necesitas calcular esto manualmente! El endpoint `GET /account/:id` de esta API calcula y devuelve automáticamente tanto el `minimumBalance` como el `spendableBalance` para cualquier cuenta Stellar.

## Multisig and Account Thresholds

Las cuentas de Stellar se pueden configurar con múltiples firmantes y un sistema de umbrales que controla qué transacciones están permitidas. Cada firmante tiene un **peso**, y la cuenta también tiene tres umbrales de transacción:

- **Umbral bajo** para operaciones simples como lecturas de cuenta, actualizaciones de datos y gestión de líneas de confianza.
- **Umbral medio** para operaciones típicas de pago y oferta.
- **Umbral alto** para acciones sensibles como establecer opciones de cuenta, agregar/eliminar firmantes o cambiar umbrales.

### Signer Weights and Combined Weight

Cada firmante en una cuenta contribuye con su peso configurado para autorizar una transacción. Stellar evalúa el peso combinado de todos los firmantes que firman una transacción y lo compara con el umbral requerido por la operación.

### Working with Multisig Accounts in StellarKit API

StellarKit API expone los detalles de múltiples firmas de la cuenta a través de endpoints dedicados:

- `GET /account/:id/signers` devuelve los firmantes actuales de la cuenta y sus pesos.
- `POST /account/:id/multisig-plan` devuelve el plan de umbral de la cuenta y cómo los firmantes contribuyen a los requisitos de umbral bajo, medio y alto.

## Understanding Claimable Balances

Un **saldo reclamable** es una entrada de ledger de Stellar que retiene fondos en nombre de uno o más futuros destinatarios sin requerir que esos destinatarios existan en la red o tomen ninguna acción por adelantado.

### How Claimable Balances Differ from Regular Payments

Con una operación de `payment` regular, la cuenta de destino debe existir, debe tener una línea de confianza para activos no nativos y recibe los fondos inmediatamente. Un saldo reclamable elimina las tres restricciones.

### Predicates — Controlling When Funds Can Be Claimed

Cada reclamante en un saldo reclamable está emparejado con un **predicado** — una regla que determina si la reclamación está permitida en un momento dado. Stellar admite cinco tipos de predicados que se pueden anidar para construir condiciones arbitrariamente complejas.

#### Unconditional

```
{ "unconditional": true }
```

El reclamante puede reclamar el saldo **en cualquier momento**, sin restricciones.

#### Time-Based: `abs_before`

```
{ "abs_before": "2026-12-31T23:59:59Z" }
```

La reclamación debe ocurrir **antes** del timestamp especificado.

#### Time-Based: `abs_after`

```
{ "abs_after": "2026-06-01T00:00:00Z" }
```

La reclamación solo está permitida **en o después** del timestamp especificado.

#### Compound: `and`

```json
{
  "and": [
    { "abs_after": "2026-06-01T00:00:00Z" },
    { "abs_before": "2026-12-31T23:59:59Z" }
  ]
}
```

**Ambos** sub-predicados deben ser verdaderos al mismo tiempo.

#### Compound: `or`

```json
{
  "or": [{ "abs_after": "2026-06-01T00:00:00Z" }, { "unconditional": true }]
}
```

**Al menos uno** de los sub-predicados debe ser verdadero.

#### Compound: `not`

```json
{
  "not": { "abs_before": "2026-06-01T00:00:00Z" }
}
```

Invierte el predicado interno.

### Practical Use Cases

| Caso de uso | Cómo ayudan los Saldos Reclamables |
| ----------- | ---------------------------------- |
| **Incorporación de nuevos usuarios** | Envía tokens a una clave pública que aún no existe. |
| **Calendarios de adquisición** | Crea un saldo con un predicado `abs_after` establecido en la fecha de adquisición. |
| **Promociones con límite de tiempo** | Usa un predicado `and` combinando `abs_after` (inicio) y `abs_before` (vencimiento). |
| **Escrow / liberación condicional** | El remitente y un mediador son ambos reclamantes con predicados distintos. |
| **Subvenciones recurrentes** | Crea múltiples saldos reclamables con fechas `abs_after` escalonadas. |

### Claimable Balance Endpoints in StellarKit API

| Endpoint | Descripción |
| -------- | ----------- |
| `GET /account/:id/summary` | Devuelve los saldos reclamables abiertos de la cuenta junto con transacciones recientes, ofertas abiertas y detalles de cuenta. |
| `GET /account/:id/claimable-balances/eligible` | Evalúa cada saldo reclamable donde la cuenta es un reclamante y los categoriza como **elegible**, **aún no reclamable** o **vencido**. |

## Understanding Liquidity Pools

Los Pools de Liquidez de Stellar son creadores de mercado automatizados (AMMs) que permiten intercambios de activos descentralizados. Esta guía explica cómo funcionan los pools, cómo ganan tarifas los proveedores de liquidez y los conceptos fundamentales detrás de la mecánica del pool.

### What is a Liquidity Pool?

Un pool de liquidez es un contrato de ledger inteligente que mantiene reservas de igual valor de dos activos y facilita los intercambios entre ellos. En lugar de depender de un operador de libro de órdenes central, el pool usa un algoritmo de precios automatizado para ejecutar operaciones y recompensar a los proveedores de liquidez.

### Pool Shares and Ownership

Cuando depositas activos en un pool de liquidez, recibes **tokens de participación del pool** proporcionales a tu contribución. Estas participaciones representan tu participación de propiedad en ambas reservas.

### Reserve Ratios and the 50/50 Rule

Los pools de liquidez de Stellar mantienen una **ratio de reservas 50/50** por valor. Cuando un usuario intercambia un activo por otro, el pool ajusta los precios según la fórmula de producto constante.

### Fee Mechanics

Cada intercambio en un pool de liquidez incurre en una **tarifa de trading**, típicamente **0.3%**. Esta tarifa se toma del monto de entrada y se distribuye a todos los titulares de participaciones del pool en proporción a su propiedad.

### Liquidity Pool Endpoints in StellarKit API

| Endpoint | Descripción |
| -------- | ----------- |
| `GET /liquidity-pools` | Recupera una lista paginada de pools de liquidez con detalles de reservas normalizados e información de tarifas. |
| `GET /liquidity-pools/:id` | Obtiene información detallada sobre un pool específico, incluyendo reservas, recuento de participaciones y puntos base de tarifa. |
| `GET /account/:id/pool-positions` | Devuelve todas las posiciones en pools de liquidez para una cuenta con valores de participación calculados y reservas equivalentes. |
| `GET /dex/pool-share-value/:poolId/:shares` | Calcula el valor equivalente de un número específico de participaciones del pool en ambos activos de reserva. |

## API Overview

### `GET /`

Devuelve una lista de endpoints de API disponibles y una breve descripción.

### `GET /health`

Devuelve el estado básico de salud del servicio.

### `GET /network-status`

Devuelve la información actual de la red Stellar, datos del último ledger, configuración de tarifas y versión del protocolo.

### `GET /fee-estimate`

Calcula una estimación de tarifa para una transacción usando la tarifa base de red actual y el recuento de operaciones solicitado.

### `GET /account/:id`

Obtiene detalles de cuenta, saldos, firmantes, umbrales, flags y saldo disponible para la clave pública Stellar dada.

### `GET /account/:id/balances`

Devuelve detalles de saldo de cuenta para XLM y todos los activos no nativos.

### `GET /account/:id/native-balance`

Devuelve solo el saldo nativo de XLM con responsabilidades de compra y venta.

### `GET /account/:id/sequence`

Devuelve el número de secuencia actual para una cuenta.

### `GET /account/:id/age`

Devuelve la edad de la cuenta, el ledger de creación y la categoría de madurez.

### `GET /account/:id/trustlines`

Devuelve todas las líneas de confianza para la cuenta con metadatos TOML resueltos desde el dominio principal del emisor.

### `GET /account/:id/summary`

Devuelve un resumen compacto de cuenta adecuado para dashboards y vistas rápidas.

### `GET /account/:id/payments`

Lista pagos y transferencias de activos para la cuenta.

### `GET /account/:id/funded-accounts`

Lista cuentas creadas por esta cuenta a través de operaciones `create_account`.

### `GET /account/:id/trades`

Devuelve operaciones ejecutadas por la cuenta en el DEX de Stellar.

### `GET /account/:id/offers`

Devuelve ofertas DEX abiertas para la cuenta.

### `GET /account/:id/offer-history`

Devuelve operaciones históricas de ofertas (crear, actualizar, eliminar) para la cuenta.

### `GET /account/:id/risk-score`

Devuelve un puntaje de riesgo calculado y los factores contribuyentes para la cuenta.

### `GET /account/:id/inactivity`

Devuelve los días desde la última transacción de la cuenta y una etiqueta de estado (`active`, `idle` o `dormant`).

### `GET /account/:id/analytics`

Devuelve analíticas básicas de actividad de cuenta derivadas del historial de transacciones de la cuenta.

### `GET /account/:id/subentry-health`

Devuelve el uso de subentradas, la capacidad restante y un nivel de advertencia cuando se acerca al límite del protocolo.

### `GET /account/:id/sponsorship`

> **Nota:** Tanto `/sponsorship` como `/sponsorships` se consolidarán en una versión futura (issue #19). Para nuevas integraciones, prefiere `/sponsorships`.

Devuelve relaciones de patrocinio — entradas en esta cuenta patrocinadas por otros, y cuentas que esta cuenta está patrocinando.

### `GET /account/:id/sponsorships`

> **Endpoint preferido.** Se consolidará con `/sponsorship` en una versión futura (issue #19).

Devuelve un resumen de patrocinio tipado con arrays `sponsoredBy` y `sponsoring`.

### `GET /account/:id/freeze-status/:assetCode/:assetIssuer`

Verifica si una línea de confianza de activo específica está congelada o parcialmente congelada en la cuenta.

### `GET /account/:id/can-receive/:assetCode/:assetIssuer`

Verifica si la cuenta puede recibir actualmente un activo específico (la línea de confianza existe, está autorizada y tiene capacidad disponible).

### `GET /account/:id/volume`

Devuelve el volumen de transacciones desglosado por activo en los últimos N días (predeterminado: 30, máx: 90).

### `GET /account/:id/pool-positions`

Devuelve todas las posiciones en pools de liquidez para la cuenta con valores de participación calculados y reservas equivalentes.

### `GET /account/:id/counterparties`

Devuelve las contrapartes de pago más frecuentes para la cuenta.

### `GET /account/:id/transactions/search`

Busca el historial de transacciones filtrado por contenido de memo.

### `POST /account/:id/multisig-plan`

Calcula las combinaciones mínimas de firmantes necesarias para cumplir cada umbral.

### `GET /transactions/:id`

Recupera el historial de transacciones para una cuenta, con paginación.

### `GET /transactions/:id/operations`

Recupera el historial de operaciones para una cuenta, con paginación.

### `POST /transactions/batch-status`

Verifica el estado de confirmación de hasta 20 hashes de transacciones en una sola solicitud.

### `GET /asset/:code/:issuer`

Devuelve metadatos y estadísticas para un activo Stellar específico.

### `GET /asset/search?code=:code`

Busca activos por código y devuelve resultados coincidentes, incluyendo detalles del emisor.

## Common Horizon Errors

Estos son los códigos de resultado de transacciones y operaciones de Horizon que los desarrolladores pueden ver al enviar transacciones a la red Stellar.

| Código de error | Significado | Cómo solucionarlo |
| --------------- | ----------- | ----------------- |
| `tx_bad_seq` | El número de secuencia de la transacción no coincide con el número de secuencia actual de la cuenta. | Recarga la cuenta de origen desde Horizon antes de construir la transacción, luego reconstrúyela y fírmala con el último número de secuencia. |
| `tx_insufficient_fee` | La tarifa de transacción es demasiado baja para el número de operaciones o las condiciones actuales de la red. | Aumenta la tarifa de transacción, usa la tarifa base actual de Horizon y multiplícala por el número de operaciones en la transacción. |
| `op_no_trust` | La cuenta de destino no tiene una línea de confianza para el activo que se está enviando. | Haz que la cuenta de destino cree una línea de confianza para el activo antes de enviar el pago. |
| `op_line_full` | La línea de confianza de destino existe pero no tiene suficiente límite restante para recibir el activo. | Pide a la cuenta de destino que aumente su límite de línea de confianza o reduce el monto del pago. |
| `op_no_destination` | La cuenta de destino no existe en la red. | Crea la cuenta primero con una operación `createAccount`, o confirma que la clave pública de destino es correcta. |
| `tx_bad_auth` | A la transacción le falta una firma requerida o tiene una firma inválida. | Firma con todos los firmantes requeridos para la cuenta de origen y las operaciones, y confirma que se usa la frase de contraseña de red correcta. |
| `op_underfunded` | La cuenta de origen no tiene fondos suficientes para completar la operación. | Añade fondos a la cuenta de origen, reduce el monto de la operación, o ten en cuenta las tarifas y los requisitos de reserva mínima. |
| `op_low_reserve` | La operación dejaría la cuenta por debajo de su reserva mínima requerida de XLM. | Mantén más XLM en la cuenta, elimina subentradas no utilizadas, o reduce la operación para que la cuenta se mantenga por encima de la reserva mínima. |

## Response Structure

Todos los endpoints de StellarKit API siguen un envelope de respuesta JSON estandarizado.

### Success Response Envelope

Cada respuesta exitosa incluye la siguiente estructura:

```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

#### Non-Paginated Success Example

```json
{
  "success": true,
  "data": {
    "accountId": "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN",
    "sequence": "12345678",
    "xlm": {
      "balance": "100.0000000",
      "minimumBalance": "1.0000000",
      "spendableBalance": "99.0000000"
    }
  },
  "meta": {}
}
```

#### Paginated Success Example

```json
{
  "success": true,
  "data": [{ "id": "txn_001", "type": "payment", "amount": "50.0000000" }],
  "meta": {
    "cursor": "eyJpZCI6InR4bl8wMDIifQ==",
    "limit": 10,
    "order": "desc"
  }
}
```

### Error Response Envelope

```json
{
  "success": false,
  "error": {
    "type": "AccountNotFound",
    "message": "Account does not exist on the Stellar network"
  }
}
```

#### Error Response Example

```json
{
  "success": false,
  "error": {
    "type": "ValidationError",
    "message": "Invalid Stellar account ID. Must be a valid public key starting with 'G'."
  }
}
```

## Request Tracing with X-Request-ID

Cada solicitud a StellarKit API recibe un identificador único para rastreo y depuración. Este header te ayuda a correlacionar solicitudes con registros del servidor.

### What is X-Request-ID?

El header `X-Request-ID` es un identificador único adjunto a cada solicitud API.

### How X-Request-ID Works

**Si envías un ID de solicitud personalizado:** StellarKit API usa el valor `X-Request-ID` que proporcionas en tu solicitud y lo devuelve en el header de respuesta.

**Si no envías un ID de solicitud:** StellarKit API genera automáticamente un UUID v4 y lo devuelve en el header de respuesta.

### Sending a Custom Request ID

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -H "X-Request-ID: mi-solicitud-001"
```

### Reading the Generated or Echoed Request ID

Cada respuesta incluye el header `X-Request-ID`. Extráelo de los headers de respuesta para registrar, rastrear o correlacionar con otros sistemas.

### Practical Examples

#### Example 1: Send a Custom Request ID and Verify It

```bash
curl -X GET "http://localhost:3000/network-status" \
  -H "X-Request-ID: mi-verificacion-001"
```

#### Example 2: Extract Auto-Generated Request ID from Response

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -s -i | grep X-Request-ID
```

#### Example 3: Using X-Request-ID with JavaScript/Node.js

```javascript
const axios = require('axios');
const response = await axios.get(
  'http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
  { headers: { 'X-Request-ID': 'mi-rastreo-' + Date.now() } }
);
console.log('Request ID:', response.headers['x-request-id']);
```

### Use Cases

| Caso de uso | Ejemplo |
| ----------- | ------- |
| **Rastreo distribuido** | Pasa el mismo ID de solicitud a través de múltiples microservicios para rastrear una acción de usuario de extremo a extremo. |
| **Correlación de logs** | Registra el ID de solicitud junto con tus eventos de aplicación. |
| **Depuración de soporte** | Cuando un usuario reporta un problema, pide el ID de solicitud de su cliente y busca en los logs de la API ese ID. |
| **Dashboards de monitoreo** | Agrega IDs de solicitud en tu sistema de monitoreo para rastrear latencia, tasas de éxito y patrones de errores. |
| **Análisis de limitación de tasa** | Usa IDs de solicitud para identificar qué solicitudes contribuyeron a alcanzar un límite de tasa. |

### Best Practices

- **Siempre registra el ID de solicitud**: Incluye el `X-Request-ID` de la respuesta en tus logs de aplicación.
- **Usa IDs personalizados significativos**: Si envías un ID de solicitud personalizado, usa un formato que tenga sentido en tu contexto de registro.
- **Correlaciona entre servicios**: En una arquitectura de microservicios, propaga el mismo `X-Request-ID` a las llamadas API downstream.
- **Adjunta a informes de errores**: Al reportar errores o fallos de API, siempre incluye el `X-Request-ID`.

## Pagination Guide

Varios endpoints en StellarKit API devuelven listas de registros y admiten paginación basada en cursor.

### Query Parameters

| Parámetro | Tipo | Predeterminado | Descripción |
| :-------- | :--- | :------------- | :---------- |
| `limit` | number | `10` | El número máximo de registros a devolver en una sola página (Máx 200, excepto `/account/:id/timeline` que tiene un máx de 50). |
| `order` | string | `desc` | El orden de clasificación cronológico de los registros: `desc` (más nuevos primero) o `asc` (más antiguos primero). |
| `cursor` | string | — | Un puntero a una ubicación específica en el conjunto de datos desde donde reanudar la obtención. |

### How Cursor-based Pagination Works

1. **Solicitud inicial**: Realiza una solicitud a un endpoint paginado sin especificar un `cursor`.
2. **Inspección de metadatos**: La respuesta exitosa contiene un objeto `meta`. Si `nextCursor` tiene un valor de cadena (y `hasMore` es `true`), hay más datos disponibles.
3. **Solicitud posterior**: Para obtener la siguiente página de resultados, incluye el valor `nextCursor` como el parámetro de consulta `cursor`.

### Step-by-Step Example

#### Step 1: Fetch the first page

```http
GET /transactions/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN?limit=2
```

#### Step 2: Fetch the next page using the cursor

```http
GET /transactions/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN?limit=2&cursor=51234566-002
```

### Paginated Endpoints

Los siguientes endpoints admiten paginación basada en cursor: `GET /transactions/:id`, `GET /transactions/:id/operations`, `GET /account/:id/payments`, `GET /account/:id/funded-accounts`, `GET /account/:id/timeline`, `GET /account/:id/transactions/search`, `GET /asset/:code/:issuer/holders`.

## Asset Format Reference

Stellar representa activos en diferentes formatos dependiendo del contexto.

### Native XLM Representation

XLM se representa en respuestas de API como `{ "asset_type": "native" }` y en formato CODE:ISSUER como `XLM:native`.

### Alphanum4 Format

Activos con códigos de 4 caracteres o menos. Formato CODE:ISSUER: `USD:GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT`

### Alphanum12 Format

Activos con códigos de más de 4 caracteres (hasta 12). Formato CODE:ISSUER: `yXLM:GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE`

### Common Asset Examples

| Activo | Formato CODE:ISSUER | Descripción |
| ------ | ------------------- | ----------- |
| **XLM (Nativo)** | `XLM:native` | Activo nativo de Stellar |
| **USDC (USD Coin)** | `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | Stablecoin emitida por Circle |
| **yXLM (Yield XLM)** | `yXLM:GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE` | Envoltorio XLM con rendimiento |
| **EUR (Euro)** | `EUR:GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT` | Activo respaldado por fiat |
| **BTC (Bitcoin)** | `BTC:GATEMHCCKCY67ZUCKTROYN24ZYT5GK4EQZ65JJLDHKHRUZI3EUEKMTCH` | Activo respaldado por Bitcoin |

### Using Asset Formats in API Requests

Los endpoints DEX usan el formato `CODE:ISSUER` como parámetros de ruta. Los endpoints de búsqueda de activos usan los parámetros de ruta directamente.

## Stellar Memo Types Reference

Las transacciones de Stellar pueden incluir un campo de memo opcional para ayudar a identificar y organizar pagos.

### MEMO_NONE

Sin memo adjunto a la transacción. Úsalo cuando la transacción sea autoexplicativa.

### MEMO_TEXT

**Tamaño máximo:** 28 bytes. Adjunta texto legible que describe el propósito de la transacción.

### MEMO_ID

**Tamaño máximo:** Entero sin signo de 64 bits. Adjunta un identificador numérico a una transacción.

### MEMO_HASH

**Tamaño máximo:** 32 bytes (SHA-256). Adjunta un hash criptográfico para representar un documento, contrato o compromiso de datos.

### MEMO_RETURN

**Tamaño máximo:** 32 bytes. Usado por receptores para devolver un pago al remitente, típicamente cuando un pago no puede procesarse.

### Choosing a Memo Type

| Escenario | Tipo recomendado | Razón |
| --------- | ---------------- | ----- |
| Sin referencia necesaria | MEMO_NONE | El más simple, sin overhead |
| Referencia de factura legible | MEMO_TEXT | Fácil de rastrear |
| Enlace a ID numérico en base de datos | MEMO_ID | Eficiente, búsquedas indexadas |
| Prueba criptográfica de documento | MEMO_HASH | Inmutable, no repudiable |
| Flujo de reembolso automatizado | MEMO_RETURN | Rastrea la transacción original |

### Querying Transactions by Memo

Usa el endpoint `GET /account/:id/transactions/search` para buscar transacciones por contenido de memo.

## Example Responses

### Health

```json
{
  "success": true,
  "data": { "status": "ok", "service": "StellarKit API", "version": "1.0.0", "network": "testnet" }
}
```

### Network Status

```json
{
  "success": true,
  "data": {
    "network": "testnet",
    "latestLedger": { "sequence": 123456, "closedAt": "2024-07-01T12:00:00Z" },
    "fees": { "baseFeeInStroops": 100, "baseFeeInXLM": "0.0000100" },
    "protocol": { "version": 21 }
  }
}
```

### Fee Estimate

```json
{
  "success": true,
  "data": {
    "operationCount": 3,
    "perOperation": { "economy": { "stroops": 100 }, "standard": { "stroops": 200 }, "priority": { "stroops": 500 } },
    "totalFee": { "economy": { "stroops": 300 }, "standard": { "stroops": 600 }, "priority": { "stroops": 1500 } }
  }
}
```

### `GET /fee-estimate`

```bash
curl -X GET "http://localhost:3000/fee-estimate?operations=3&fresh=true"
```

### `GET /fee-estimate/surge-status`

```bash
curl -X GET "http://localhost:3000/fee-estimate/surge-status"
```

### `GET /fee-estimate/trends`

```bash
curl -X GET "http://localhost:3000/fee-estimate/trends"
```

## Understanding Stellar Fees

Las tarifas de Stellar se pagan en unidades diminutas de XLM llamadas stroops. Un XLM equivale a 10,000,000 stroops, por lo que una tarifa de 100 stroops es 0.0000100 XLM. Cuando la red tiene capacidad de sobra, las transacciones que pagan la tarifa base generalmente son suficientes. Cuando muchas transacciones compiten por el espacio del ledger, Stellar usa precios de pico: las transacciones que ofrecen tarifas más altas tienen más probabilidades de incluirse primero.

## Understanding XDR

XDR (External Data Representation) es el formato de serialización binaria que Stellar usa para codificar transacciones, operaciones y resultados en el ledger.

### Where XDR Appears in API Responses

| Campo | Endpoint | Descripción |
| ----- | -------- | ----------- |
| `envelopeXdr` | `GET /transactions/:id`, `GET /account/:id/transactions/search` | El envelope completo de la transacción firmada. |
| `envelopeXdr` | `GET /stream/transactions/:id` (stream SSE) | Los mismos datos del envelope, devueltos a través del formateador de transacciones de streaming. |
| `resultXdr` | `GET /stream/transactions/:id` (stream SSE) | El resultado de la transacción tal como lo registró el ledger. |
| `resultMetaXdr` | `GET /stream/transactions/:id` (stream SSE) | Cambios de entrada de ledger producidos por la transacción. |

### When You Need to Decode XDR

XDR se vuelve relevante cuando necesitas: inspeccionar operaciones brutas, depurar transacciones fallidas, auditar cambios de estado del ledger, o re-firmar o reenviar.

### Decoding XDR

Usa el endpoint `POST /utils/decode-xdr` para convertir cualquier envelope de transacción codificado en Base64 en un objeto JSON legible.

## TypeScript Support

Este repositorio publica declaraciones de tipos en `types/index.d.ts`. Usa estos tipos para hacer tu integración de cliente type-safe.

### Example

```typescript
import type { AccountResponse, ApiError } from "stellarkit-api";

async function loadAccount(accountId: string) {
  const response = await fetch(`http://localhost:3000/account/${accountId}`);
  const payload = await response.json();
  if (!response.ok) {
    const error = payload as ApiError;
    throw new Error(error.error.message);
  }
  return payload as AccountResponse;
}
```

## Development

### Run tests

```bash
npm test
```

### Lint

```bash
npm run lint
npm run lint:fix
```

### Seed testnet data

```bash
npm run seed
```

## Contributing

¡Las contribuciones son bienvenidas! Consulta `CONTRIBUTING.md` para ver las pautas sobre pull requests, reporte de incidencias y estilo de código.

## License

Este proyecto está licenciado bajo la Licencia MIT.

### `GET /account/:id`

Devuelve detalles completos de cuenta para una clave pública Stellar.

### `GET /account/:id/pool-positions`

Devuelve todas las posiciones en pools de liquidez para una cuenta con valores de participación calculados y reservas equivalentes.

### `GET /account/:id/transactions/search`

Busca el historial de transacciones para una cuenta Stellar y filtra los resultados por contenido de memo.

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `memo` | string | Sí | Valor del memo a buscar |
| `memo_type` | string | No | Filtrar por tipo de memo: `text`, `id`, `hash`, `return` |
| `limit` | number | No | Número de resultados (predeterminado: 10, máx: 200) |
| `cursor` | string | No | Cursor de paginación de respuesta anterior |
| `order` | string | No | Orden de clasificación: `asc` o `desc` (predeterminado: `desc`) |

### `GET /transactions/:id`

Devuelve historial de transacciones paginado para una cuenta.

| Param | Tipo | Predeterminado | Descripción |
|-------|------|----------------|-------------|
| `limit` | number | `10` | Número de resultados (máx 200) |
| `order` | string | `desc` | `asc` o `desc` |
| `cursor` | string | — | Cursor de paginación de respuesta anterior |

### `GET /transactions/:id/operations`

Devuelve historial de operaciones paginado para una cuenta. Mismos parámetros de consulta que arriba.

### `GET /asset/:code/:issuer`

Devuelve metadatos y estadísticas para un activo Stellar específico.

### `GET /dex/spread/:sellAsset/:buyAsset`

Calcula el diferencial bid-ask para un par de trading en el DEX de Stellar.

**Formato de activo**: `CODE:ISSUER` (por ejemplo, `XLM:native`, `USDC:GA5Z...`)

### `GET /asset/:code/:issuer/holders`

Devuelve cuentas paginadas que tienen una línea de confianza para un activo Stellar específico.

| Param | Tipo | Predeterminado | Descripción |
|-------|------|----------------|-------------|
| `limit` | number | `10` | Número de titulares (máx 200) |
| `order` | string | `desc` | `asc` o `desc` |
| `cursor` | string | — | Cursor de paginación de respuesta anterior |

### `GET /asset/search?code=:code`

Busca todos los activos con un código dado en todos los emisores.

## 📡 Streaming & WebSockets

### `WS /stream/ledgers`

Establece una conexión WebSocket en vivo y en tiempo real para transmitir actualizaciones del ledger de Stellar.

#### Message Format

Cada actualización del ledger se transmite como un objeto JSON que contiene:

```json
{
  "sequence": 51234567,
  "closedAt": "2026-05-26T20:15:00Z",
  "baseFee": 100,
  "transactionCount": 54
}
```

#### CLI Example (wscat)

```bash
wscat -c ws://localhost:3000/stream/ledgers
```

#### Browser WebSocket API Example

```javascript
const ws = new WebSocket("ws://localhost:3000/stream/ledgers");
ws.onmessage = (event) => {
  const ledger = JSON.parse(event.data);
  console.log("Nuevo ledger cerrado:", ledger);
};
```

#### Node.js Example

```javascript
const WebSocket = require("ws");
const ws = new WebSocket("ws://localhost:3000/stream/ledgers");
ws.on("message", (data) => {
  const ledger = JSON.parse(data.toString());
  console.log("Nuevo ledger:", ledger);
});
```

## Development

Para crear una cuenta de testnet de Stellar financiada para desarrollo/testing local, ejecuta:

```bash
npm run seed
```

## 🧪 Running Tests

```bash
npm test
```

Los tests usan [Jest](https://jestjs.io/) + [Supertest](https://github.com/ladjs/supertest). El informe de cobertura se genera en `coverage/`.

## 🤝 Contributing

¡Las contribuciones son muy bienvenidas! Este proyecto participa en el **[Programa Stellar Wave en Drips](https://www.drips.network/wave/stellar)** — puedes ganar recompensas por resolver issues abiertos.

**Para contribuir:**

1. Haz fork del repositorio
2. Crea una rama de características: `git checkout -b feat/tu-caracteristica`
3. Realiza commits de tus cambios: `git commit -m "feat: añade tu característica"`
4. Push y abre un Pull Request

## 👥 Community

- [Contributors](CONTRIBUTORS.md) — Ve a todos los que han contribuido a StellarKit API
- [Code of Conduct](CODE_OF_CONDUCT.md) — Nuestros estándares de comunidad

## 📁 Project Structure

```
stellarkit-api/
├── docs/
├── examples/
├── src/
│   ├── config/
│   ├── middleware/
│   ├── routes/
│   ├── services/
│   ├── utils/
│   ├── index.js
│   └── websocket.js
├── tests/
├── .env.example
├── package.json
└── README.md
```

## Understanding the Stellar DEX

La red Stellar incluye un exchange descentralizado (DEX) integrado que permite a cualquiera intercambiar activos directamente en el ledger.

### Offers, Bids, and Asks

Las operaciones en el DEX de Stellar funcionan a través de **ofertas** — órdenes en el ledger que dicen "Venderé X cantidad del activo A por Y cantidad del activo B."

- **Bids** — órdenes de compra. Las más altas son los precios más altos que un comprador está dispuesto a pagar.
- **Asks** — órdenes de venta. Las más bajas son los precios más bajos que un vendedor aceptará.

### Trading Pairs

Un par de trading en el DEX de Stellar es simplemente dos activos cualesquiera. No hay proceso de listado central — si dos cuentas crean ofertas coincidentes para cualquier par de activos, existe un mercado.

### Path Payments

Un **pago de ruta** es una operación especial de Stellar que te permite enviar un activo mientras el destinatario recibe un activo diferente. Stellar encuentra automáticamente una ruta de conversión a través de uno o más activos intermedios en el DEX, ejecutando las operaciones atómicamente en una sola transacción.

### DEX Endpoints

| Endpoint | Descripción |
| -------- | ----------- |
| `GET /dex/spread/:sellAsset/:buyAsset` | Obtiene el libro de órdenes en vivo para un par de trading y devuelve el mejor bid, mejor ask, diferencial, precio medio y profundidad del libro de órdenes. |
| `GET /dex/arbitrage/:assetCode/:assetIssuer` | Usa la búsqueda de rutas de recepción estricta de Horizon para verificar si existe una ruta circular desde un activo de regreso a sí mismo. |

## 🗺 Roadmap

Ver [ROADMAP.md](ROADMAP.md) para la dirección planificada del proyecto.

## 🌐 Stellar Resources

- [Portal de Desarrolladores de Stellar](https://developers.stellar.org)
- [SDK Stellar para JavaScript](https://github.com/stellar/js-stellar-sdk)
- [Referencia de la API Horizon](https://developers.stellar.org/api/horizon)
- [Discord de Stellar](https://discord.gg/stellardev)
- [Programa Stellar Wave](https://www.drips.network/wave/stellar)

## 📄 License

[MIT](LICENSE)

## Rate Limiting

StellarKit API aplica límites de solicitudes para proteger el servicio y proporcionar acceso justo para todos los clientes. De forma predeterminada, la API aplica el siguiente límite por dirección IP de origen:

- **Predeterminado:** 100 solicitudes por 15 minutos (por IP)

Cuando se atienden solicitudes, la API incluye los siguientes headers de respuesta:

- `RateLimit-Limit`: El número máximo de solicitudes permitidas en la ventana actual.
- `RateLimit-Remaining`: Cuántas solicitudes quedan en la ventana actual.
- `RateLimit-Reset`: Timestamp de época UNIX (segundos) cuando se restablece la ventana actual.

### Local setup diagnostics

Ejecuta `npm run doctor` para diagnosticar problemas de configuración local.

### Compose a muxed address

Usa el SDK de Stellar para componer una dirección muxeada (M-address) desde una clave pública G-address y un ID de cuenta numérico.

### Security contact

Consulta `.well-known/security.txt` si está configurado `SECURITY_CONTACT` en el entorno, o contacta al equipo a través de los canales de la comunidad Stellar.
