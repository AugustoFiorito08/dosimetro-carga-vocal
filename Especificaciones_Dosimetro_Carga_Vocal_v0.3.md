# Dosímetro de Carga Vocal con Identificación del Hablante

**Documento de especificaciones del sistema**  
**Versión del sistema:** 0.9.0  
**Versión del documento:** 1.2  
**Fecha:** 2026-11-28 (primera versión: 2026-11-04, sistema 0.3; el nombre del archivo conserva ese origen)  
**Estado:** Prototipo experimental sujeto a identificación paramétrica y validación experimental

## 1. Descripción general

El Dosímetro de Carga Vocal con Identificación del Hablante v0.3 es una aplicación experimental para computadora que registra y procesa la señal obtenida mediante un micrófono externo próximo a la boca. Su finalidad es estimar la carga acumulada por el uso de la voz de una persona evaluada.

No es un dosímetro de ruido ambiental. El nivel acústico se utiliza solamente como una de las variables necesarias para caracterizar la emisión vocal y controlar la calidad de la señal. El sistema no calcula exposición ocupacional a ruido ni sustituye a un sonómetro o dosímetro de ruido.

El prototipo identifica fonación probablemente atribuible al hablante previamente enrolado, rechaza ruido y voces no coincidentes, estima la frecuencia fundamental, calcula un estado dinámico de carga reciente y actualiza simultáneamente cinco modelos matemáticos candidatos.

## 2. Finalidad y aplicaciones previstas

El sistema está diseñado para:

- medir el tiempo de fonación atribuible al hablante evaluado;
- medir el tiempo de no fonación;
- calcular el porcentaje de fonación;
- caracterizar episodios vocales y pausas;
- estimar la frecuencia fundamental de la voz;
- representar la acumulación y recuperación de la carga vocal reciente;
- calcular y comparar cinco modelos de dosis vocal dinámica;
- estudiar la influencia de la continuidad, fragmentación y pausas sobre la carga calculada;
- generar datos para identificación paramétrica y validación experimental;
- apoyar investigaciones sobre sobrecarga vocal ocupacional, especialmente en profesiones de alta demanda vocal.

No está diseñado para:

- medir dosis de ruido ocupacional;
- diagnosticar disfonía, fatiga vocal o lesión de los pliegues vocales;
- establecer incapacidad laboral;
- determinar por sí solo un límite permisible;
- reemplazar una evaluación otorrinolaringológica, fonoaudiológica, acústica o epidemiológica;
- efectuar identificación biométrica forense.

## 3. Arquitectura funcional

La cadena de procesamiento es:

```text
Micrófono externo
        |
        v
Adquisición de audio digital
        |
        v
Control de calidad y estimación del ruido de fondo
        |
        v
Detección de actividad vocal y periodicidad
        |
        v
Estimación de F0 y características espectrales
        |
        v
Comparación con el perfil del hablante enrolado
        |
        +--> Voz atribuida al hablante
        +--> Voz no atribuida
        +--> Ruido rechazado
        +--> Silencio
        +--> Señal incierta
        |
        v
Actualización de H y de los cinco modelos de carga vocal
        |
        v
Visualización, registro y exportación CSV
```

## 4. Hardware

### 4.1 Equipo principal

- Computadora personal con navegador compatible.
- Micrófono externo de diadema o lavalier, preferentemente próximo a la boca.
- Interfaz USB o interfaz de audio compatible, cuando corresponda.
- Altavoces o auriculares no son necesarios para la medición.

### 4.2 Configuración recomendada del micrófono

- Posición fija y reproducible.
- Distancia boca-micrófono documentada.
- Cable asegurado para reducir artefactos de movimiento.
- Control automático de ganancia desactivado, cuando el controlador lo permita.
- Supresión de ruido y cancelación de eco desactivadas durante la adquisición científica, siempre que el navegador y el dispositivo lo permitan.
- Calibración previa y posterior si se pretende expresar presión acústica en pascales o nivel de presión sonora en decibeles.

### 4.3 Navegadores

Se recomienda utilizar versiones actuales de Google Chrome o Microsoft Edge. El navegador debe permitir `getUserMedia` y selección del dispositivo de entrada.

## 5. Adquisición de audio

El sistema permite seleccionar explícitamente el micrófono externo de la PC. La aplicación solicita autorización para acceder al dispositivo y procesa la señal localmente.

Variables primarias:

- muestras de audio digital;
- marca temporal;
- energía eficaz de la trama;
- relación señal-ruido estimada;
- periodicidad;
- frecuencia fundamental;
- características espectrales;
- score de semejanza con el hablante enrolado;
- decisión de atribución;
- motivo de rechazo.

La amplitud digital no debe interpretarse automáticamente como presión acústica en Pa. Esa conversión exige calibración de la cadena completa (§5.1).

Antes de cualquier análisis (medición de ambiente, enrolamiento y medición), cada trama pasa por un filtro pasa-altos Butterworth de 2.º orden con corte en 50 Hz. El filtro elimina el offset DC y el ruido de baja frecuencia que agregan muchos micrófonos y conversores, y que de otro modo inflarían la energía eficaz, el piso de ruido y la SNR, y desplazarían energía fuera de la banda vocal. El corte queda por debajo del límite inferior de F0 (70 Hz), con una pérdida aproximada de 1 dB a 70 Hz. El filtro procesa todas las tramas, también en reposo y en pausa, para que su estado sea continuo. La frecuencia de corte se registra en los parámetros exportados (`highPassHz`).

### 5.1 Calibración acústica

La presión eficaz se obtiene de la amplitud digital mediante:

```text
P_RMS = C_mic * A_digital

C_mic = P_ref / A_digital,ref
P_ref = 20 µPa * 10^(L_ref / 20)
```

Donde `L_ref` es el nivel conocido de un tono de referencia en dB SPL: un calibrador acústico (habitualmente 94 o 114 dB SPL a 1 kHz) o un tono estable medido con un sonómetro en la posición del micrófono. `A_digital,ref` es la media energética del RMS de las tramas del tono durante 5 s. Todas las tramas pasan antes por el filtro pasa-altos, igual que durante la medición.

La captura se rechaza si:

- dura menos de 3 s;
- alguna muestra satura (pico ≥ 0,999);
- no hay señal;
- la desviación estándar del nivel de las tramas supera 0,5 dB (tono inestable).

Secuencia:

- **Calibración previa:** fija `C_mic` para la próxima sesión. Sin ella, la sesión queda en unidades relativas.
- **Verificación posterior:** repite la captura al terminar la sesión y calcula la deriva respecto de la calibración que usó la sesión:

```text
delta_C = 100 * (C_post - C_pre) / C_pre        (%)
delta_C_dB = 20 * log10(C_post / C_pre)         (dB)
```

La sesión se marca fuera de tolerancia cuando `|delta_C_dB|` supera 0,5 dB. Los límites de 0,5 dB (estabilidad y deriva) son provisionales y deben preregistrarse tras la validación de banco.

La calibración corrige la ganancia de toda la cadena (micrófono, interfaz y navegador) solo para la posición, la ganancia y el dispositivo con que se realizó. Cualquier cambio de ganancia o de dispositivo exige recalibrar.

## 6. Enrolamiento e identificación del hablante

### 6.1 Enrolamiento

El hablante evaluado registra una muestra de voz de aproximadamente 10 a 20 segundos. La muestra debe contener habla clara, variación fonética suficiente y una relación señal-ruido adecuada.

Desde la versión 0.5 el enrolamiento es guiado: la primera mitad con la voz habitual y la segunda en voz alta, como al dar clase. El perfil debe cubrir la voz elevada porque es la que más carga aporta; con un perfil enrolado solo en voz normal, la voz elevada de la propia docente se rechaza en buena parte.

### 6.2 Perfil acústico

La versión 0.5 utiliza:

- 12 coeficientes cepstrales de envolvente espectral sobre banco de filtros Mel, calculados sobre el espectro de potencia suavizado con una media móvil de 400 Hz, más ancha que la separación entre armónicos, para que la envolvente dependa del tracto vocal y mucho menos de F0;
- centroide espectral global;
- estandarización de cada característica con la media y la dispersión del enrolamiento;
- hasta ocho prototipos fonéticos (k-means), cada uno con su varianza por dimensión;
- distancia de Mahalanobis normalizada al prototipo más cercano, `delta = min_c (1/d) * sum_j (z_j - c_j)^2 / v_cj`;
- calibración por hablante: durante el enrolamiento se hace una validación cruzada en 5 bloques contiguos (se entrena con 4 y se mide la distancia del bloque restante); `delta_ref` es la mediana de esas distancias de voz propia no vista (mínimo 0,25);
- puntaje relativo `s = exp(-delta / (4,5 * delta_ref))` en (0, 1]: una trama típica de la docente puntúa alrededor de 0,80, cualquiera sea su variabilidad, el micrófono o la sala;
- coherencia de F0: el enrolamiento guarda el rango de F0 de la voz normal y la voz alta (percentiles 2 y 98). Una trama con F0 por encima de 1,25 veces el máximo o por debajo del mínimo dividido por 1,3 no se atribuye (motivo `f0_out_of_range`) y cuenta como puntaje 0 para el suavizado;
- suavizado temporal del puntaje (media móvil exponencial, peso 0,2 por trama, unos 0,2 s) con histéresis: se acepta con `s >= 0,65` (`delta <= 1,9 * delta_ref`) y se deja de aceptar con `s < 0,60` (`delta > 2,3 * delta_ref`); valores provisionales, ajustables con el umbral de similitud;
- estimación de calidad del perfil: la proporción de la voz propia reservada que el perfil atribuiría con el umbral vigente. Se muestra al enrolar y se registra en los parámetros del CSV como `ownAcceptance`, junto con `referenceDistance` y el rango de F0 (`f0Low`, `f0High`). Es conservadora, porque cada bloque se evalúa con un modelo entrenado con el 80 % del enrolamiento. Por debajo de 60 % se sugiere repetir el enrolamiento.

La versión 0.5.0 inicial usaba una escala absoluta (`s = exp(-delta / 3)`, aceptación con `delta <= 0,86`), ajustada con voces sintéticas cuyas vocales se repetían idénticas (`delta` propio de alrededor de 0,3). En voz real, una trama propia bien modelada tiene `delta` cercano a 1 o mayor, de modo que la mayor parte de la voz de la docente quedaba rechazada. La calibración por hablante corrige ese error.

La versión 0.3 usaba similitud coseno sobre los coeficientes sin estandarizar. Ese puntaje resultaba cercano a 1 para casi cualquier voz, porque el coseno ignora la magnitud y los primeros coeficientes son parecidos entre personas. En voces sintéticas (fuente glotal y formantes) aceptaba el 100 % de las tramas de una voz similar y también de una voz masculina.

### 6.3 Regla de aceptación

La fonación se incorpora a la carga únicamente cuando se cumplen simultáneamente los criterios de voz, identidad y calidad:

```text
Phi_k = V_k * W_k * Q_k
```

Donde:

- `V_k = 1`: se detecta una emisión vocal periódica;
- `W_k = 1`: la emisión es compatible con el perfil enrolado;
- `Q_k = 1`: la calidad de la señal es suficiente;
- `Phi_k = 1`: fonación aceptada y atribuida al hablante.

Si cualquiera de los tres factores es cero, la trama no incrementa la dosis vocal.

### 6.4 Alcance

El procedimiento es un clasificador experimental de hablante objetivo frente a no objetivo. No constituye identificación biométrica forense. Debe validarse con sensibilidad, especificidad, falsa aceptación y falso rechazo.

Referencia con voces sintéticas (fuente glotal y formantes, 48 kHz, 30 s por voz, clasificador completo con los valores por defecto), con un perfil enrolado en voz normal y voz alta. La columna «estable» repite cada vocal idéntica; la columna «realista» varía los formantes y la inclinación espectral de cada vocal hasta ±10 % y su duración, como en el habla real. Porcentaje de tramas sonoras atribuidas a la docente:

| Voz evaluada | Estable | Realista (±10 %) |
|---|---|---|
| Docente, voz normal | 98 % | 99 % |
| Docente, F0 +15 % | 98 % | 95 % |
| Docente, F0 +35 % (grito) | 60 % | 95 % |
| Docente, F0 −15 % | 100 % | 100 % |
| Voz similar del mismo sexo (formantes +6 %, F0 +12 %) | 1 % | 96 % |
| Formantes +3 %, F0 +5 % | 99 % | 98 % |
| Otra mujer (formantes −8 %) | 0 % | 87 % |
| Niño o niña (F0 280 Hz, formantes +20 %) | 0 % | 1 % |
| Voz masculina | 0 % | 0 % |

Estimación de calidad del perfil: 81 % con voz estable y 100 % con voz realista. Los umbrales actuales priorizan atribuir la voz propia: con variabilidad realista, una voz adulta del mismo sexo y F0 parecida se atribuye casi siempre, y solo la coherencia de F0 la descarta cuando su tono queda fuera del rango enrolado.

Prueba de campo (2026-11-20, micrófono de celular, 50 s, la persona enrolada y otra voz hablando por turnos y a la vez). La voz enrolada tuvo F0 entre 111 y 149 Hz y la otra entre 194 y 453 Hz. El puntaje espectral separó ambas voces (AUC 0,91 trama a trama; mediana 0,74 la propia y 0,48 la otra), pero con aceptación en 0,75 y suavizado 0,05 solo se atribuyó el 28 % de la voz propia. Reproduciendo esa sesión con la regla actual:

| Regla | Voz propia | Otra voz |
|---|---|---|
| 0,75 / 0,70, suavizado 0,05 (anterior) | 28 % | 0 % |
| 0,65 / 0,60, suavizado 0,2, sin coherencia de F0 | 90 % | 21 % |
| 0,65 / 0,60, suavizado 0,2, máximo de F0 enrolado 150-170 Hz | 83-84 % | 0 % |
| 0,65 / 0,60, suavizado 0,2, máximo de F0 enrolado 190 Hz | 87 % | 14 % |

El 24 % de las tramas de esa sesión tuvo periodicidad insuficiente, sobre todo mientras hablaban las dos personas a la vez. Esas tramas no se atribuyen a nadie: con un único micrófono, el habla superpuesta subestima la dosis.

Conclusión: con variabilidad realista, el método separa de forma fiable las voces cuyo tono o tracto vocal difieren claramente (niños frente a un adulto, voces masculinas frente a femeninas y viceversa), pero no a otra persona adulta de timbre y tono parecidos. La variación entre vocales de una misma persona es comparable a la diferencia entre dos personas de tracto vocal similar.

Las pruebas `tests/speaker-verification.test.js` fijan una versión reducida de ambos escenarios (16 kHz).

Con estas características espectrales, dos voces con tractos vocales casi idénticos no se distinguen; para eso hace falta un modelo de embeddings de hablante entrenado (por ejemplo x-vector o ECAPA). Estos valores son sintéticos y no reemplazan la validación con voces reales.

## 7. Rechazo de ruido y señales no válidas

Una señal no se considera voz únicamente porque supere un umbral de amplitud. El sistema combina criterios para rechazar:

- señal inferior a la puerta adaptativa;
- relación señal-ruido insuficiente;
- ruido aperiódico o de banda ancha;
- impulsos con factor de cresta elevado;
- energía fuera de la banda vocal;
- voz no coincidente con el perfil enrolado;
- señal incierta.

Las categorías se contabilizan por separado:

1. Fonación atribuida.
2. Voz no atribuida.
3. Ruido rechazado.
4. Silencio.
5. Señal incierta.

El ruido se usa para decidir la calidad de la señal, no para calcular una dosis de ruido.

## 8. Variables de uso vocal

El sistema calcula:

- tiempo total de evaluación;
- tiempo de fonación atribuida;
- tiempo de no fonación;
- porcentaje de fonación;
- porcentaje de no fonación;
- duración de episodios vocales;
- duración de pausas;
- número de episodios aceptados;
- frecuencia fundamental por trama válida;
- nivel relativo o presión calibrada;
- estado dinámico de carga reciente;
- dosis acumulada por cada modelo.

El porcentaje de fonación se calcula como:

```text
Porcentaje_fonacion = 100 * T_fonacion / (T_fonacion + T_no_fonacion)
```

La definición de no fonación debe conservar la clasificación original para distinguir silencio, ruido, voz ajena y señal incierta.

## 9. Estado dinámico de carga vocal

El estado de carga reciente se actualiza mediante:

```text
H_k = H_(k-1) * exp(-beta * Delta_t) + Phi_k * Delta_t
```

Donde:

- `H_k`: estado dinámico de carga reciente;
- `beta`: constante de recuperación, en `s^-1`;
- `Delta_t`: intervalo temporal, en segundos;
- `Phi_k`: fonación aceptada, 0 o 1.

Cuando existe fonación atribuida, `H` aumenta. Durante la no fonación, `H` decae exponencialmente. La constante de tiempo y la semivida son:

```text
tau = 1 / beta

t_1/2 = ln(2) / beta
```

`beta` es un parámetro experimental y no debe interpretarse como constante fisiológica validada hasta completar la identificación paramétrica.

Bajo fonación continua, `H` tiende a `Delta_t / (1 - exp(-beta * Delta_t))`, que es aproximadamente `tau = 1 / beta`. Por lo tanto, el dominio alcanzable de `H` está acotado por `beta` (300 s con `beta = 1/300 s^-1`), y los parámetros de las funciones de memoria deben fijarse en relación con ese dominio.

## 10. Carga acústica normalizada

La función inicial es:

```text
I_k = (P_k / P_0)^2
```

Donde:

- `P_k`: presión acústica eficaz de la emisión vocal, o magnitud relativa si no existe calibración;
- `P_0`: referencia del modelo;
- `I_k`: carga acústica normalizada.

Con calibración acústica (§5.1), `P_k` está en Pa y `P_0 = 1 Pa` (94 dB SPL) por defecto, configurable. `P_0` es una convención de normalización del modelo, no un valor fisiológico, y se registra en los parámetros exportados (`referencePressure`).

Si no existe calibración, los resultados deben rotularse como relativos. La presión captada por el micrófono no equivale directamente a presión subglótica ni a presión de colisión de los pliegues vocales.

### 10.1 Intensidad normalizada a la voz propia (sin calibración)

En el protocolo de estudio cada participante usa su propio celular, con una diadema del mismo tipo y marca a 2–3 cm de la boca, y no hay sonómetro. La sensibilidad de cada celular es distinta: con `I_k = (P_k / P_0)^2` sobre la amplitud digital, la misma voz en un celular 12 dB más sensible daba **16 veces** más dosis. Sin calibración acústica, la intensidad se normaliza a la voz normal de cada participante:

```text
I_k = (P_k / P_ref)^2 = 10^((L_k − L_ref) / 10)
```

- `L_ref` sale de una **referencia vocal estandarizada** (desde 0.9.0), un paso propio después del enrolamiento: 30 s de lectura del texto estándar (`viento-norte-sol-v1`, §23.1) en **voz habitual**, cómoda, no de clase; si la lectura termina antes, se vuelve a empezar. `A_ref` es la **mediana** de la RMS de las tramas aceptadas como fonación propia (`V = W = Q = 1`), y `L_ref = 20·log10(A_ref)`. Hacen falta al menos 8 s de fonación aceptada; si no, la toma se rechaza y hay que repetirla.
- Junto con la mediana se guardan P10, P25, P75 y P90 del nivel de esas tramas, la duración de la toma y los segundos de fonación aceptada. `P90 − P10` indica qué tan pareja fue la voz de referencia: una dispersión grande sugiere que la mediana no representa bien la voz habitual. No hay un umbral de rechazo por dispersión: se registra para el análisis.
- Sin calibración acústica, la referencia es obligatoria para iniciar. Se toma cada día, con la diadema ya colocada (basal diario). Un nuevo enrolamiento o una nueva calibración del ambiente la descartan.
- **Referencia estable (decisión 2 del protocolo, desde diciembre de 2026).** La primera vez que una docente usa un celular y una diadema, el paso de la voz habitual pide **tres lecturas** del texto, con una pausa corta entre cada una. `A_ref` estable es la mediana de los tres `A_ref`; se guardan además el CV de los tres (en %), la diferencia en dB entre la mayor y la menor, y las estadísticas de cada lectura. La última lectura es también la del día. Las jornadas siguientes piden una sola lectura, la diaria.
  - Las **dosis se normalizan a la referencia estable**. La diaria se guarda igual (`ownVoiceRef`) como covariable: la jornada lleva `ownVoiceRefDbfs` = el nivel que usaron las dosis (el estable), `ownVoiceRef` = la lectura del día y `ownVoiceBaseline` = `createdAt`, `levelDbfs`, `cvPct` y `spreadDb` de la estable. La cabecera de las tramas guarda `pressureScale.a0Rms` (la estable) y `a0DailyRms` (la del día), así que las dosis se pueden recalcular con cualquiera de las dos.
  - Vale para la misma docente, la misma instalación de la app (un identificador aleatorio guardado en el celular, nunca uno del equipo) y el mismo micrófono. Del micrófono se guarda una clave corta de su nombre, nunca el nombre, porque puede llevar el del dueño. Con otro celular, otra diadema o una app reinstalada se toman de nuevo las tres lecturas.
  - Se guarda en el celular por código de docente y, con la cuenta de esa docente y su consentimiento vigente, en la base (`voice_baselines`, §14.1): se escribe una vez y no se edita; la lee el analista de su escuela, nunca la directora; la baja del consentimiento la borra. Si no se pudo enviar, se envía al iniciar la próxima sesión. Código: `src/store/voice-baseline.js`.
  - Por qué las dos: la referencia diaria compensa cada día la colocación de la diadema (un error de 1 dB multiplica la dosis por 1,26), pero se mueve si la voz llega ya cansada. La estable no tiene ese sesgo pero no compensa la colocación. Analítica muestra la diferencia diaria − estable (mediana, P10–P90 y jornadas con más de 3 dB) y el recálculo exacto puede usar la referencia diaria como análisis de sensibilidad (§12.5). Con el piloto se decide cuál queda como principal en `MODEL_DK_v1.0`.
  - Las sesiones calibradas no usan referencia. Las jornadas anteriores tienen solo la diaria y sus dosis no cambian.
- Hasta 0.8.0, `L_ref` era la mediana de la primera mitad del enrolamiento (unos 7,5 s de habla libre). Las dosis normalizadas de 0.8.0 y 0.9.0 no son comparables: la versión del algoritmo las distingue.
- La sensibilidad del celular afecta por igual a `P_k` y a `P_ref`, así que se cancela. `I = 1` es la voz normal de la persona, `I ≈ 4` equivale a +6 dB sobre ella y `I = 10` a +10 dB.
- Las unidades se rotulan `normalized`. `L_ref` se exporta como `ownVoiceRefDbfs` en los parámetros del CSV y como `ownVoiceRefDbfs` en la jornada; el CSV de los tableros lo incluye en `own_voice_ref_dbfs`. La jornada lleva además `ownVoiceRef` (`method = connected_speech`, `textId`, `p10Dbfs`, `p25Dbfs`, `p50Dbfs`, `p75Dbfs`, `p90Dbfs`, `durationS`, `validS`), y los parámetros del CSV, `ownVoiceRefMethod`, `ownVoiceRefTextId`, `ownVoiceRefP10Dbfs`, `ownVoiceRefP25Dbfs`, `ownVoiceRefP75Dbfs`, `ownVoiceRefP90Dbfs` y `ownVoiceRefValidS`; con referencia estable, también `ownVoiceDailyDbfs` (la lectura del día) y `ownVoiceBaselineCvPct`. El CSV de los tableros suma `own_voice_daily_dbfs`, `own_voice_baseline_dbfs` y `own_voice_daily_minus_baseline_db`.
- `H` depende solo de la fonación (§9), no de `I`, así que no cambia; las constantes de `f(H)` tampoco.
- Con esta normalización, `D_0` se lee como **ciclos equivalentes a voz normal**: hablar todo el día a voz normal da `D_0 = D_c`. Los modelos con memoria ponderan además por la carga reciente.
- Con calibración acústica se mantiene la presión en Pa (§10) y no se normaliza.

Interpretación y límites:

- La dosis normalizada mide el **esfuerzo relativo a la propia voz**, no la exposición acústica absoluta. Una persona cuya voz normal ya es fuerte aparece con `I ≈ 1` hablando así. La hipótesis de trabajo es que el esfuerzo relativo explica la fatiga. Se pone a prueba comparando qué exposición predice mejor ΔF, ΔE y ΔCPPS: `D_c`, `D_0` o los modelos con memoria.
- No permite un TLV de intensidad absoluto. Los límites transferibles en unidades físicas se derivan de `D_t` y `D_c`, que no dependen de la calibración.
- Un error en `L_ref` multiplica toda la jornada por `10^(error/10)`: 1 dB equivale a ×1,26 y 3 dB a ×2. Por eso hay que mantener estable la colocación de la diadema y enrolar con la voz habitual, no forzada. Conviene analizar `log(D_k)` y vigilar la estabilidad de `L_ref` de cada participante entre días.
- La normalización supone que el celular no aplica control automático de ganancia. Si lo aplica, el nivel deja de reflejar el esfuerzo (§4.2). La captura pide desactivar el control automático de ganancia, la supresión de ruido y la cancelación de eco. Desde 0.9.0, lo que el navegador informa para la pista (`getSettings()`) se guarda con cada sesión: en la jornada, `capture` (`autoGainControl`, `noiseSuppression`, `echoCancellation`: `true`, `false` o `null` si el navegador no lo informa), y en los parámetros del CSV, `agc`, `noiseSuppression` y `echoCancellation` (`on`, `off` o `unknown`). El navegador no expone la ganancia del micrófono, así que no se registra. Un `false` informado no garantiza que el fabricante del celular no procese la señal por debajo del navegador.
- Los tableros nunca mezclan unidades. Si hay jornadas guardadas con unidades distintas (`normalized`, `calibrated` o `relative`, por ejemplo jornadas de prueba anteriores a la 0.7.0), la barra de datos muestra un selector de unidades. Por defecto se muestran las de la jornada más reciente, y el contador indica cuántas jornadas quedaron fuera. Los registros sin unidades se toman como `relative`. El CSV de los tableros sigue exportando todas las jornadas, con su columna `units`.

## 11. Modelos matemáticos implementados

Todos los modelos utilizan la misma señal, `F0_k`, `I_k`, `Phi_k`, `H_k` y `Delta_t`.

### 11.1 Modelo sin memoria

```text
D_0,k = D_0,k-1 + F0_k * I_k * Phi_k * Delta_t
```

Función:

```text
f_0(H) = 1
```

Es el modelo nulo para evaluar si el término de memoria mejora el desempeño.

### 11.2 Modelo lineal

```text
D_L,k = D_L,k-1 + F0_k * I_k * Phi_k * (1 + alpha_L * H_k) * Delta_t
```

Función:

```text
f_L(H) = 1 + alpha_L * H
```

### 11.3 Modelo potencial

```text
D_P,k = D_P,k-1 + F0_k * I_k * Phi_k * [1 + a * (H_k / H_ref)^p] * Delta_t
```

Función:

```text
f_P(H) = 1 + a * (H / H_ref)^p
```

### 11.4 Modelo exponencial principal

```text
D_E,k = D_E,k-1 + F0_k * I_k * Phi_k * exp(alpha_E * H_k) * Delta_t
```

Función:

```text
f_E(H) = exp(alpha_E * H)
```

Este es el modelo principal del desarrollo original. Se conserva como modelo candidato, sin asumir que la fisiología vocal sea necesariamente exponencial.

### 11.5 Modelo saturante

```text
D_S,k = D_S,k-1 + F0_k * I_k * Phi_k * [1 + A * H_k / (K_H + H_k)] * Delta_t
```

Función:

```text
f_S(H) = 1 + A * H / (K_H + H)
```

Los parámetros `alpha_L`, `a`, `p`, `H_ref`, `alpha_E`, `A`, `K_H` y `beta` deben identificarse y validarse experimentalmente.

### 11.6 Anclaje común de los parámetros

Para que los modelos sean comparables, todas las funciones de memoria se anclan en dos puntos:

```text
f(0) = 1
f(H*) = f*
```

Con `H*` en segundos y `f* >= 1`, los parámetros de forma se derivan así:

```text
alpha_L = (f* - 1) / H*
a       = f* - 1,   H_ref = H*,   p libre (por defecto 2)
alpha_E = ln(f*) / H*
A       = (f* - 1) * (K_H + H*) / H*,   K_H libre (por defecto H*)
```

Valores provisionales por defecto: `beta = 1/300 s^-1`, `H* = tau = 1 / beta = 300 s`, `f* = 2`. Como `H` no supera aproximadamente `tau` bajo fonación continua, `f*` es la máxima amplificación que puede alcanzar cualquier modelo candidato en el dominio alcanzable. Los modelos difieren solo en la curvatura entre `0` y `H*` (convexa, lineal o cóncava), que es justamente la hipótesis a contrastar.

Reglas de configuración:

- Si se modifica `beta` sin indicar `H*`, el anclaje se recalcula con `H* = 1 / beta`.
- Si `beta = 0` (sin recuperación) y no se indica `H*`, se usa `H* = 300 s`.
- Los parámetros de forma indicados explícitamente (`alpha_L`, `a`, `H_ref`, `alpha_E`, `A`) prevalecen sobre los derivados del anclaje.

El anclaje es una convención de comparación, no un resultado fisiológico. `H*` y `f*` se registran en los parámetros exportados.

### 11.6 bis Modelo general anidado (exploración)

Para elegir el modelo con los datos, los cinco modelos se escriben como casos particulares de una sola ecuación (`src/math/general-model.js`):

- memoria de dos estados: `H = w·H¹ + (1 − w)·H²`, con `Hⁱₖ = Hⁱₖ₋₁·e^(−βᵢ·Δt) + Φₖ·Δt`;
- carga: `u(H) = c·Hᵖ / (1 + (H/K)ᵖ)`;
- respuesta: `f(H) = (1 + λ·u)^(1/λ)` con λ ≥ 0, y `f = e^u` en λ = 0, su límite exacto.

D₀ es c = 0; D_L, λ = 1, p = 1, K = ∞ (α_L = c); D_P, λ = 1, K = ∞ (c = a/H_refᵖ); D_E, λ = 0, p = 1, K = ∞ (α_E = c); D_S, λ = 1, p = 1 (A = c·K, K_H = K); w = 1 es la memoria de un solo estado del motor. Siempre f(0) = 1. Con p = 1 y K = ∞, la fuerza se ancla como en §11.6: f(1/β) = f*, c = β·(f*^λ − 1)/λ (β·ln f* en λ = 0). Los tests comprueban que cada caso particular coincide con su modelo. No cambia las dosis guardadas ni `MODEL_DK_v1.0`: solo lo usa la búsqueda automática de Analítica (§12.5).

### 11.7 Dosis convencionales

Como referencia sin término de memoria, comparable con la literatura (Titze, Švec y Popolo, 2003), se calculan:

```text
D_t,k = D_t,k-1 + Phi_k * Delta_t            (dosis de tiempo, s)
D_c,k = D_c,k-1 + Phi_k * F0_k * Delta_t     (dosis de ciclos, ciclos vibratorios)
```

No dependen de la presión ni de `H`. Permiten construir condiciones experimentales con dosis convencional equivalente y distinta distribución temporal de pausas.

### 11.8 Dosis de distancia (retirada)

La dosis de distancia `D_d` (Titze, Švec y Popolo, 2003) se retiró de la aplicación el 2026-12-10: no se usa en el estudio. El campo `doses.distance` se conserva en las jornadas y en la base, siempre vacío, para que los registros anteriores sigan siendo válidos.

## 12. Interfaz

La pantalla funcional incluye:

- selector de micrófono;
- medición de ambiente;
- calibración de nivel;
- enrolamiento del hablante;
- umbral de similitud;
- iniciar, pausar, continuar y finalizar;
- estado de atribución;
- score de hablante;
- relación señal-ruido;
- frecuencia fundamental;
- nivel relativo o calibrado;
- tiempo de fonación;
- tiempo de no fonación;
- porcentaje de fonación;
- voz no atribuida;
- ruido descartado;
- silencio;
- estado `H`;
- valores de los cinco modelos;
- dosis convencionales `D_t` (s) y `D_c` (ciclos), en las tarjetas de la sesión y en «Mi jornada» (§11.7);
- gráfico temporal;
- zonas provisionales;
- exportación CSV.

Las zonas de carga son provisionales y no deben interpretarse como límites clínicos o legales.

### 12.1 Partitura vocal

La solapa **Partitura vocal** muestra la evolución temporal de toda la sesión como una partitura: seis pistas sincronizadas sobre un mismo eje de tiempo (hora del día desde el inicio de la sesión).

| Pista | Contenido | Nota |
|---|---|---|
| 1. `Φ(t)` | bloques de fonación atribuida y pausas | intensidad proporcional a la fracción de fonación de cada columna |
| 2. `F0` (Hz) | media de `F0` en la fonación | sin valores en las pausas; escala fija 75-350 Hz, ampliada si los datos la exceden |
| 3. `L_p` | nivel medio en la fonación, en dB SPL si la sesión está calibrada (40-110) o en dBFS (−70 a 0) | escala ampliada solo por los percentiles 2-98 de los datos |
| 4. `H(t)` (s) | estado de carga reciente | estado matemático del modelo, no fatiga medida |
| 5. `ΔD/Δt` | dosis ganada en cada columna dividida por el tiempo que cubre, por minuto | picos de acumulación; cero en las pausas |
| 6. `D` | dosis acumulada elegida: `D_0`, `D_L`, `D_P`, `D_E` o `D_S` | siempre creciente o plana; mesetas en las pausas |

- Las pausas de 2 s o más se sombrean en todas las pistas; los intervalos con la sesión en pausa se muestran como huecos, nunca como datos.
- Al pasar el cursor, una línea vertical recorre las seis pistas y un recuadro muestra la hora y el valor de cada pista en ese instante.
- Los datos se guardan por trama y se reducen a una columna cada 2 píxeles antes de dibujar, para sostener una jornada completa. Mientras llegan tramas, la partitura se redibuja como máximo cada 0,7 s y solo si la solapa está visible.
- La solapa incluye la analogía musical (altura → `F0`, duración → fonación, dinámica → nivel, silencios → pausas, secuencia → historia de exposición `H`) y la advertencia "Modelo conceptual · validación pendiente".
- Las comparaciones entre jornadas y entre docentes están en las pestañas de tableros (§12.2-§12.5).

**Barra de la jornada (horario semanal).** Arriba de las pistas, la fila 0 dibuja la jornada declarada por la docente para ese día (§12.7): cada tramo de clase en color con una «C» y cada recreo en claro con una «R», centradas; las horas se leen en el eje. Líneas verticales a cada hora en punto y media hora del reloj (:00 y :30) cruzan la barra y las seis pistas, para leer la jornada y la voz a la misma hora. Si el horario se superpone con la medición, el eje de tiempo se estira para cubrirlo entero aunque la medición empiece después o termine antes; una sesión fuera del horario declarado conserva su propio eje. Se dibuja en la sesión en vivo y en una jornada pasada («Ver partitura»). Antes de iniciar una sesión, la fila muestra como vista previa el horario de hoy o, si hoy no hay clases, el del próximo día con clases dentro de la semana, aclarado en la fila («Vista previa: lunes 30/11»). Sin horario para ese día, la fila no aparece.

### 12.2 Registro de jornadas

El paso **Jornada (tableros)** guarda un resumen de cada sesión (`vd-des-workday/1`) en el navegador (IndexedDB). El resumen no contiene audio ni tramas; incluye:

- código seudónimo del trabajador (calculado en el servidor a partir de su CUIL, que no se guarda; §14.2), CUIT del contrato (11 dígitos), código del sector (letras, números, `.`, `-` o `_`, sin espacios ni nombres), puesto de trabajo y su código CIUO-88 de 4 dígitos (solo el código: la descripción está en la app);
- fecha, inicio, duración y tiempo de fonación;
- todas las dosis (`D_0`, `D_L`, `D_P`, `D_E`, `D_S`, `D_t`, `D_c`) y `H` final;
- percentiles 10, 50 y 90 de `F0` y del nivel;
- proporción de tiempo clasificado con certeza (calidad de la jornada);
- dosis acumuladas al final de cada minuto (línea de tiempo);
- eventos automáticos e interrupciones de captura; los eventos de contexto marcados por la docente (llamado de atención, explicación, actividad grupal, recreo, otro) ya no se registran desde el 2026-12-07, pero las jornadas anteriores los conservan y siguen siendo válidas;
- fatiga vocal percibida antes y después de la jornada, en una escala visual analógica de 0 a 100 (desenlace primario del protocolo), optativas;
- fatiga registrada durante la recuperación, en horarios fijos después de la jornada (`fatigue.recovery`, §24), optativa;
- versión del algoritmo y origen (`live`, `import` o `demo`).

**Autoguardado.** Mientras la sesión mide o está en pausa, la jornada se guarda sola en IndexedDB cada 2 minutos y además al pausar, al finalizar, ante una interrupción de la captura y al ocultar o cerrar la página (en este último caso, sin garantía de que la escritura termine). Es el mismo registro `vd-des-workday/1` con el mismo identificador, reemplazado en su lugar, más un campo optativo `checkpoint: { status, savedAt }`: `in_progress` mientras la sesión sigue y `recovered` cuando se encuentra al abrir la aplicación tras un cierre inesperado (se conserva, aparece en los tableros y se avisa una sola vez). El guardado manual escribe el registro final sin ese campo; los registros sin `checkpoint`, incluidos todos los anteriores, son finales. Las escrituras se hacen de a una, en orden, y el guardado manual siempre es la última. Si el docente cambia el código durante la sesión, se borra el autoguardado con el código anterior. Iniciar una sesión nueva sin haber guardado la anterior pide confirmación y descarta su autoguardado. El autoguardado necesita los códigos de docente, escuela y aula; sin ellos se avisa y no se guarda. Nunca guarda audio.

Cada jornada puede llevar además dos campos optativos para el envío a una base analítica (§14.1): `sessionUuid`, un UUID aleatorio de la sesión, y `deviceId`, un identificador aleatorio de la instalación.

Desde 0.9.0, las jornadas medidas llevan también `ownVoiceRef` (estadísticos de la referencia vocal, solo en sesiones `normalized`) y `capture` (procesamiento del navegador sobre el micrófono), descritos en §10.1. Los registros anteriores no los tienen y siguen siendo válidos.

Las jornadas se exportan e importan como JSON (`vd-des-workdays/1`) para reunir las de varios equipos; al importar se omiten los identificadores ya presentes y se informan los registros inválidos.

**Eventos automáticos (reglas provisionales):** fonación sostenida, cuando una ventana de 120 s tiene al menos 60 % de fonación (se recorta a sus bordes con voz); nivel elevado, cuando la voz supera durante 3 s o más la mediana de la propia jornada en 6 dB. Describen el patrón acústico; no identifican la actividad ni diagnostican fatiga.

### 12.3 Mi jornada

Vista del docente para una jornada elegida: fonación, tiempo observado, porcentaje de fonación, dosis de la jornada frente a su propia mediana, EVA pre y post, dosis acumulada y tasa por minuto, la recuperación después de la jornada (registro de la EVA en cada horario fijo, R(t), T₅₀, T₉₀ y AUC_F; §24). No muestra los eventos (ni una lista ni marcas en el gráfico de la dosis acumulada); los eventos se siguen guardando en la jornada.

**Velocidad vocal.** `V_v = D / T_j` es la velocidad media con que se acumula la dosis del modelo elegido en la jornada, en u/min: el promedio de la tasa de acumulación sobre el tiempo de la jornada, como un nivel equivalente sobre el tiempo de trabajo. `T_j` es el tiempo de la jornada del horario de ese día (inicio a fin, con las pausas incluidas, §12.7); los tableros lo toman del horario de la persona. Como la dosis solo cuenta el tiempo medido, se muestra la cobertura (`T_medido / T_j`) y, si es menor al 80 % (provisional), no se calcula `V_v`. Informa la velocidad de la carga, no la de la fatiga.

**Desglose de la dosis.** Como la dosis es un producto, se separa en forma exacta en cuatro factores, `D = D_t × F0̄ × Ī × f̄`:

| Factor | Cálculo | Qué informa |
|---|---|---|
| Tiempo de fonación | `D_t = Σ Φ·Δt` | cuánto se habló |
| Frecuencia media | `F0̄ = D_c / D_t` | vibraciones por segundo de voz |
| Intensidad media | `Ī = D_0 / D_c` | intensidad ponderada por ciclos; con unidades `normalized`, 1 es la voz normal de la referencia y se muestra también en dB (`10·log10 Ī`) |
| Peso de la carga reciente | `f̄ = D / D_0` | cuánto pesó la falta de pausas según el modelo elegido; con `D_0` no aplica |

Cada factor se compara con el rango habitual de la misma persona: P25–P75 de sus jornadas que empezaron antes (la intensidad, solo con jornadas en las mismas unidades). Por encima del P75 es «por encima de lo habitual», por debajo del P25 «por debajo»; con menos de 3 jornadas anteriores no hay rango. El panel informa un desvío respecto de la voz cotidiana, no una causa de fatiga: esa relación se estudia en Analítica.

Con una cuenta de docente (sus jornadas) o de analista (las de sus escuelas, solo para leer), la lista junta las jornadas del celular con las de la base que no están en él (de otro celular o anteriores a un borrado). Las de la base se rearman al leerlas: las dosis, H, la carga por minuto, F0, el nivel y los avisos automáticos se recalculan desde sus tramas con las reglas del motor, y las encuestas, la recuperación y las actividades se leen de sus tablas. Las tramas se bajan una sola vez y quedan en el celular; una jornada cuyas tramas todavía no llegaron completas se cuenta en un aviso y aparece cuando llegan. La recuperación de una jornada que está solo en la base se escribe directamente en ella. «Ver partitura» dibuja en la partitura una jornada pasada, reproducida trama por trama; no se puede durante una sesión ni antes de guardarla.

### 12.4 Dirección

Vista preventiva por escuela y semana, **solo con agregados**: nunca muestra el código de un docente ni un dato de menos de 3 docentes que tengan ese valor. La calcula la base (`public.director_summary`, §14.1) y la directora recibe solo el resumen, nunca filas de jornadas. Incluye:

- cantidad de docentes y de jornadas de la semana; si son menos de 3 docentes, solo eso, con un aviso de privacidad;
- dosis media y fatiga post media, con la variación respecto de la semana anterior (cada promedio exige 3 docentes con ese dato, también el de la semana anterior);
- cantidad de docentes con EVA pre media ≥ 30, sin nombres;
- mapa de calor aula × día con la dosis media: el aula necesita 3 docentes en la semana y cada celda 3 docentes con dosis ese día;
- carga por aula con su zona (baja, media o alta) frente a los niveles de acción provisionales. Los niveles no se muestran ni salen de la base, porque cada corte es la dosis de alguna jornada;
- distribución de la EVA pre y post;
- percentiles 10, 50 y 90 de la EVA pre por día, solo los días con 5 docentes o más con ese dato (con 3 valores, los tres percentiles devuelven los valores).

La misma cuenta está escrita en JavaScript (`src/stats/director-summary.js`) para los datos simulados, y un test exige que las dos den el mismo resultado.

### 12.5 Analítica

Vista de investigación sobre todas las jornadas disponibles. El **desenlace** se elige entre cinco (decisión 4 del protocolo): **primario**, ΔF (cambio de EVA post − pre, por defecto); **secundarios**, AUC_F de 0 a 4 h y T₉₀ (§24.4), ΔE (esfuerzo Borg CR10 post − pre; caso: ΔE ≥ 2 puntos, provisional) y ΔCPPS (CPPS de la /a/ sostenida post − pre; caso: una caída de al menos 1 dB, provisional; se usa la /a/ y no la lectura del texto, supuesto a confirmar). D₀ es el **comparador** de los modelos con memoria (decisión 10) y se rotula así en las tablas. La distribución, la tabla de jornadas, la dosis-respuesta, las ROC, el corte de Youden y los niveles de acción usan el desenlace elegido:

- KPI con la estructura jerárquica sesión ⊂ persona ⊂ escuela contada por separado: personas (N), sesiones (n) con la mediana de sesiones por persona, las válidas y las pérdidas por calidad (validez < 90 %), escuelas (J); además última recepción, calidad global y participación mensual. Una persona con cinco jornadas cuenta N = 1 y n = 5;
- distribución de la dosis elegida y del cambio de EVA (post − pre), con n, media, mediana, DE, P25, P75 y P95 (cuantiles tipo 7);
- últimas jornadas recibidas, ocultas por defecto tras el enlace «Ver últimas jornadas recibidas»; abiertas, siguen abiertas al cambiar los filtros;
- dosis-respuesta con la respuesta en **% de casos** (pedido de la usuaria, 4 de diciembre de 2026: «necesito que sea dosis - respuesta como era antes, pero la respuesta en % de casos»): la curva es una regresión logística del caso del desenlace elegido (0/1 por jornada) sobre la dosis, con banda de confianza al 95 % (Wald sobre el logit), de 0 a 100 %; encima, el % observado de jornadas caso en 10 tramos de igual cantidad de jornadas según la dosis, con IC 95 % de Wilson, el punto en la mediana del tramo y su tamaño según la cantidad de jornadas. Las jornadas se tratan como independientes (el modelo mixto queda pendiente). Va también al informe JSON (`src/stats/case-curve.js`). Debajo, la respuesta continua: regresión lineal (OLS) del desenlace sobre la dosis, R² y rho de Spearman. El selector «Eje de la curva» cambia la dosis D por la **velocidad vocal** `V_v = D / T_j` (§12.3, en u/min); quedan afuera, y se cuentan, las jornadas sin horario para ese día o con una medición que cubre menos del 80 % de la jornada;
- **¿Dosis o velocidad vocal?**: regresión logística del caso sobre `log D`, sobre `log V_v` y sobre `log D + log T_j` (contiene a las otras dos, porque `log V_v = log D − log T_j`), con una penalización ridge pequeña y validación cruzada en 5 grupos de personas; se compara la log-loss fuera de muestra, con la diferencia velocidad − dosis y su error agrupado por persona. Si la correlación entre `log D` y `log V_v` supera 0,98, el tiempo de jornada casi no varía y el panel dice que no se pueden distinguir. Hacen falta 20 jornadas con `V_v`, 5 casos y 5 controles. Exploratorio y provisional (`src/stats/vocal-velocity.js`);
- curvas ROC de cada modelo para el caso del desenlace elegido: **cambio de EVA ≥ umbral** (configurable, 20 puntos por defecto y provisional, porque el protocolo exige fijar la magnitud mínima relevante antes de analizar), con AUC de Mann-Whitney e intervalo de Hanley-McNeil al 95 %; **AUC_F ≥ umbral** (20 EVA·h por defecto) o **T₉₀ > umbral** (240 min por defecto), todos provisionales;
- en el corte de Youden (empates a la mayor sensibilidad): sensibilidad, especificidad, VPP y VPN con intervalos de Wilson al 95 %;
- niveles de acción provisionales: C1 = corte de Youden y C2 = menor corte con especificidad ≥ 0,90, con zonas baja, media y alta, siempre con ícono y texto;
- dónde está la variabilidad (ICC, documento 09): ICC de Dₖ (la dosis elegida), ΔF, T₉₀ y AUC_F, cada uno con IC 95 %, σ² entre personas, σ² intra persona, N y n (ver abajo);
- perfil semanal y separación dentro/entre personas (ver abajo);
- recálculo desde la serie por segundo (ver abajo);
- exportación de los resúmenes en CSV y del informe reproducible en JSON (ver abajo).

**ICC.** Modelo de intercepto aleatorio por persona, Y = μ + bᵢ + eᵢⱼ, estimado por ANOVA de un factor: σ²intra = MS intra, σ²entre = máx(0, (MS entre − MS intra)/n₀), con n₀ el tamaño medio de grupo para cantidades distintas de jornadas por persona (n₀ = (n − Σnᵢ²/n)/(N − 1)). ICC = σ²entre / (σ²entre + σ²intra), nunca negativo. IC 95 % de Searle con los cuantiles de F(N − 1, n − N), acotado a [0, 1]. Entran las jornadas a la vista con ese dato (un T₉₀ censurado no entra). Hace falta al menos 2 personas y alguna con más de una jornada; si no, «—». Con menos de 10 personas se avisa que el intervalo es muy ancho. Se muestra el valor continuo con su intervalo, sin semáforos ni cortes de Koo y Li: describe dónde se concentra la variabilidad y no es un indicador de riesgo ni de causa. No incluye el nivel escuela ni covariables (modelo mixto completo, pendiente). Validado con el ejemplo de Shrout y Fleiss (1979), propiedades exactas de F y la cobertura del intervalo en datos simulados (`tests/icc.test.js`). Código: `src/stats/icc.js`.

**Perfil semanal (documento 09, FR-ICC-05, AC-ICC-06).** Tabla de lunes a viernes, o por día medido de cada semana (1.º, 2.º…, el orden de las jornadas de cada persona dentro de su semana; elegible con «Agrupar por»), con las sesiones n y, para Dₖ (la dosis elegida), PRE, ΔF, T₉₀ y AUC_F, la media y entre paréntesis «intra»: la media de la diferencia de cada jornada con el promedio de su persona (sobre sus jornadas con ese dato y con día asignado). La media de un día cambia si ese día midieron otras personas; «intra» no. Sábados y domingos no entran en la vista por día de la semana. Código: `src/stats/longitudinal.js`.

**Dentro de cada persona y entre personas (documento 09, FR-ICC-04, AC-ICC-03).** El desenlace elegido sobre la dosis elegida se separa en dos pendientes (Wang y Maxwell, 2015): dentro, OLS de (y − ȳᵢ) sobre (x − x̄ᵢ) juntando a todas las personas, IC 95 % t con n − N − 1 grados de libertad; entre, OLS de ȳᵢ sobre x̄ᵢ con una fila por persona, IC t con N − 2 (sin IC con dos personas). Se expresan por cada potencia de 10 cercana a la DE de la dosis. Un gráfico muestra las diferencias de cada jornada con el promedio de su persona. Son estimadores directos, no el modelo mixto completo, y describen asociación, no causa. El perfil y las dos pendientes van también en el informe JSON.

**Versión y reproducibilidad (documento 09, FR-ICC-09/10).** Debajo de los filtros, una línea nombra el modelo (`MODEL_DK_v1.0`, provisional hasta congelarlo después de validarlo), la huella de sus parámetros (los del motor y q = 2), la huella de los datos a la vista y la versión de la app. La huella de los datos se calcula sobre lo medido o declarado en cada jornada (identidad, hora, duración, calidad, unidades, fatiga y recuperación), no sobre las dosis, que dependen del modelo; no cambia con el orden de las jornadas. Las dos huellas son FNV-1a de 64 bits: identifican el contenido, no lo protegen. «Exportar informe (JSON)» descarga `informe_analitica_<huella de datos>.json` (`vd-analytics-report/1`) con: fecha, versión de la app, modelo con sus parámetros y huella, datos (huella, N, n, J, mediana de sesiones por persona, válidas, pérdidas por calidad, unidades y los códigos de las jornadas), criterios de calidad, dosis, desenlace y umbral elegidos, resultados (los cuatro ICC con IC 95 % y componentes de varianza, la dosis-respuesta, el AUC de cada modelo y el corte de Youden), métodos y limitaciones. Nunca nombres, audio ni tramas. Con los mismos datos y el mismo modelo el informe se repite igual, salvo la fecha: los cálculos ordenan las jornadas antes de sumar. Código: `src/stats/analysis-report.js`.

**Referencia diaria y estable (§10.1).** Para las jornadas con las dos referencias, la diferencia diaria − estable en dB: cuántas jornadas, mediana, P10–P90 y cuántas pasan de 3 dB. El recálculo exacto puede elegir la referencia: estable (la de las dosis) o diaria, como análisis de sensibilidad; las jornadas con una sola referencia usan esa.

**Jornadas de la base.** Con la cuenta de analista, Analítica suma a las jornadas del navegador las de las escuelas que tiene asignadas, rearmadas desde sus tramas como en Mi jornada (§12.3). La serie por segundo ya no se envía: se rearma desde las tramas al leerlas.

**Recálculo exacto desde las tramas** (rotulado «Exploración fuera de MODEL_DK_v1.0»: el modelo fija q = 2 y A₀ sin factor, decisión 3). Un botón recorre trama por trama cada jornada a la vista con los parámetros de los deslizadores, el exponente q de I = (P/P₀)^q (1 a 4) y la referencia A₀ de la voz propia multiplicada por un factor (0,5 a 2); las jornadas calibradas o en unidades relativas conservan su escala. Da la misma tabla de ρ, AUC y diferencia con D₀. El cálculo tarda alrededor de 1 segundo por cada jornada de 6 h (con 100 jornadas, cerca de 2 minutos), por eso corre a pedido y no con los deslizadores.

**Recálculo desde la serie por segundo.** Las jornadas que tienen `perSecond` (§14.1) se recalculan en el navegador con un deslizador por parámetro, agrupados por familia. Los rangos son los de búsqueda del documento de parámetros de f(H) (§2 y §16), ampliados para incluir los valores del motor; cada deslizador empieza en el valor con el que el motor midió las jornadas (§11.6, `DEFAULT_MODEL_PARAMS`), así que de entrada el recálculo reproduce las dosis guardadas:

| Familia | Parámetro | Rango | Inicial (motor) |
|---|---|---|---|
| Memoria | β | 0,001–0,100 s⁻¹ | 1/300 ≈ 0,0033 |
| Lineal | α_L | 0,001–0,100 s⁻¹ | 1/300 ≈ 0,0033 |
| Potencial | a | 0,10–3,00 | 1,00 |
| Potencial | p | 0,50–3,00 | 2,00 |
| Exponencial | α_E | 0,001–0,060 s⁻¹ | ln 2/300 ≈ 0,0023 |
| Saturante | A | 0,25–6,00 | 2,00 |
| Saturante | K_H | 5–600 s | 300 |

H_ref queda fijo en 300 s (el H* del motor) y no se ajusta, porque a, p y H_ref se compensan entre sí (documento de parámetros, §7). Cada parámetro de forma mueve solo su modelo y β solo la memoria: el ancla del motor, que ata las formas a β, no se aplica al mover los deslizadores. Un botón vuelve a los valores del motor. Segundo a segundo se aplica H_k = H_(k−1)·e^(−β) + phonation_k y cada modelo suma phonation_k · f0I_k · f(H_k), con las mismas funciones de memoria que el motor. Mover un deslizador recalcula al instante:

- por modelo, sobre las jornadas con serie: rho de Spearman con el desenlace elegido, AUC con su IC 95 % y la diferencia de AUC con D₀, que es la referencia;
- para una jornada elegida: la dosis recalculada de cada modelo, cuántas veces D₀ es, y sus ΔF, AUC_F y T₉₀.
- curvas exploratorias: dosis-respuesta (OLS con banda al 95 %, R² y rho) del modelo elegido en «Modelo de la curva» (D_L por defecto) y ROC de los cinco modelos, con las dosis recalculadas y solo las jornadas con serie.

Las curvas exploratorias están dentro del panel y separadas de las principales: la dosis-respuesta, las ROC, el corte de Youden y los niveles de acción de arriba siguen usando las dosis guardadas y no cambian al mover los parámetros. Así los umbrales provisionales no se eligen mirando el resultado. Ajustar mirando las curvas exploratorias da AUC optimistas: los valores elegidos se congelan y se validan en jornadas nuevas (documento de parámetros, §12–14).

Las dosis guardadas en las jornadas no cambian: el recálculo vive solo en pantalla. Las jornadas sin serie (anteriores a ella, importadas sin ella o simuladas) se cuentan aparte, con un aviso de que no admiten recálculo; si ninguna la tiene, el panel lo dice en lugar de mostrar la tabla. A 1 Hz no se sabe cómo se repartió la voz dentro de cada segundo: frente al cálculo por trama, las dosis con memoria difieren alrededor de 0,1 % con los valores del motor (β = 1/300) o β = 0,005, 1 % con 0,03 y 2–3 % con 0,1; D₀ coincide salvo el redondeo con que se guarda la serie. No hay tabla de juegos de parámetros ni versionado: esos valores todavía se exploran, no se congelan.

Las AUC son aparentes (misma muestra); la validación agrupada por docente, los modelos mixtos y los splines quedan para el análisis definitivo. Todas las pantallas indican "Valores provisionales · sin umbrales sanitarios validados".

**Muestra: una jornada por persona.** Por defecto, Analítica analiza una sola jornada por persona: la primera válida (al menos el 90 % del tiempo clasificado con certeza), por fecha de inicio y, si empatan, por identificador. Así nadie cuenta más de una vez, aunque se la mida varias veces (por ejemplo, una jornada por mes). La regla está fijada de antemano y no mira el desenlace: nunca se elige la «peor» ni la «mejor» jornada. Una persona sin ninguna jornada válida queda afuera. Los indicadores dicen cuántas jornadas se recibieron y cuántas quedaron afuera por repetidas o por no válidas. Todo usa esta muestra: los indicadores, las distribuciones, la curva dosis-respuesta, las ROC, los niveles de acción, la búsqueda automática y el informe JSON (`dataset.sampling`). La evolución de la participación y las últimas jornadas recibidas muestran todo lo recibido. El selector «Muestra» permite elegir «Todas las jornadas», que necesitan el ICC, el perfil semanal y los efectos dentro y entre personas; con una jornada por persona esos paneles quedan vacíos y lo avisan. El CSV de resúmenes exporta todas las jornadas.

**Búsqueda automática del modelo y el corte (exploratoria).** Al abrir Analítica, la app busca sola, en segundo plano, el modelo y el corte, con las jornadas a la vista que tienen serie por segundo (las grabadas en el equipo y las de la base, reconstruidas desde sus tramas) y caso funcional `CASE_FUNC_v0.1` conocido. Prueba D₀ y una grilla del modelo general (§11.6 bis) con p = 1, K = ∞ y w = 1: β de 1/30 a 1/3600 s⁻¹ (8 valores), λ ∈ {1; 0,5; 0} y f* ∈ {1,25; 1,5; 2; 3; 5}, 121 modelos. Para cada uno calcula la dosis de cada jornada y ajusta una regresión logística del caso sobre log(1 + dosis/mediana), evaluada en 5 grupos de personas dejadas afuera (pérdida logarítmica). Elige el más simple que está a menos de un error estándar del mejor, con error agrupado por persona (D₀, después λ = 1, después λ ≠ 1); λ ≠ 1 solo se prueba desde 30 casos. Con 200 remuestreos por persona calcula la ganancia frente a D₀ (IC 95 %), la estabilidad (qué parte de los remuestreos elige la misma memoria: estable desde el 70 %) y los IC de los cortes de Youden y C2 del modelo elegido. Si la búsqueda no supera a D₀, los cortes son los de D₀, con la dosis guardada de cada jornada: coinciden con los Niveles de acción con Dosis D₀ y Desenlace «Caso funcional»; con un candidato, los cortes están en la escala de su propia dosis. Los Niveles de acción dicen con qué dosis, qué caso y qué muestra se calcularon. Muestra uno de cuatro estados: **Datos insuficientes** (menos de 10 personas, 20 casos o 20 controles; dice cuántos faltan), **Sin diferencia con D0**, **Candidato** o **Candidato estable**. El resultado se guarda por huella de datos y umbral del caso: solo se recalcula cuando cambian. Propone y no aplica: las dosis, los paneles y `MODEL_DK_v1.0` no cambian; usar un candidato exige congelarlo como versión nueva (decisión 10) y confirmarlo con el análisis definitivo. El informe JSON lo incluye en `results.modelSearch` (con `K = null` para ∞) cuando corresponde a los datos exportados. Los datos de demostración no tienen serie por segundo, así que con ellos la búsqueda informa datos insuficientes.

**Datos simulados:** un conjunto reproducible (3 escuelas, aulas de al menos 3 docentes, 4 semanas hábiles, ausencias y EVA faltantes) permite ver los tableros sin datos reales. Siempre se muestra con el aviso "DATOS SIMULADOS" y nunca se mezcla con las jornadas guardadas. La fatiga simulada sigue la hipótesis nula del protocolo (la memoria no aporta), de modo que ningún modelo resulta favorecido por construcción: la demo no es evidencia. La recuperación simulada sigue F(t) = F_pre + ΔF·e^(−t/τ) con ruido, con τ creciente con `D_0` y alrededor de un horario de cada ocho sin registrar; usa su propia secuencia aleatoria, así que no cambia ningún otro valor simulado.

### 12.6 Vista docente (celular)

La docente usa una vista propia, pensada para el celular, con el mismo motor de medición que la vista técnica. Se abre sola en pantallas de hasta 760 px de ancho; el botón «Vista técnica» / «Vista docente» cambia de una a otra y la elección queda guardada en el navegador. La vista técnica conserva la calibración acústica, el umbral de similitud, la exportación del CSV y los tableros de Dirección y Analítica.

**Recorrido guiado**, una pantalla por vez, con el avance marcado arriba: datos (códigos seudónimos, que se recuerdan), micrófono (diadema a 2–3 cm de la boca), silencio del ambiente (5 s), reconocimiento de la voz (15 s: primero voz normal y, desde la mitad, voz de clase; si la app reconoce menos del 60 % de la voz de prueba, se ofrece repetir o seguir), voz habitual (lectura del texto estándar, 30 s; la primera vez con ese celular y esa diadema, tres lecturas con una pausa entre cada una, §10.1; no hace falta si la sesión está calibrada), y cómo está la voz antes de empezar, en el orden del protocolo de §23.1: primero las pruebas acústicas, obligatorias porque son el dato objetivo de la voz (/a/ sostenida y lectura del texto estándar, que se muestra en la misma pantalla); después el esfuerzo (Borg CR10, eligiendo una de las diez frases; obligatorio), la fatiga vocal (EVA, obligatoria) y la sequedad y la molestia (EVA), cada una con su consigna y los textos de los extremos de la hoja de respuesta. La primera vez, antes de todo, se muestran los tres ejemplos de referencia del esfuerzo. Después viene el inicio.

**Durante la jornada**: tiempo transcurrido; estado de la medición (micrófono, señal y voz reconocida en los últimos 10 s); tiempo y porcentaje hablado; pausa actual; F0 actual y su mediana del día; volumen en dB respecto de la voz habitual (dB SPL si la sesión está calibrada); carga acumulada (`D_0`, en vibraciones ponderadas por el volumen) y su comparación con la propia historia; pausa y fin.

**Comparación con la propia historia.** No hay umbrales validados, así que la carga no se muestra en zonas verde, amarilla o roja, ni como porcentaje de un límite, ni con alertas de «alta carga». Se compara la `D_0` acumulada con la que tuvieron las jornadas anteriores de la misma docente, con las mismas unidades, en el mismo minuto transcurrido (solo cuentan las jornadas que duraron al menos eso): por encima del P75 es «por encima de tu jornada habitual», entre la mediana y el P75 es «algo por encima de tu mediana» y el resto, «dentro de tu jornada habitual». Hacen falta 5 jornadas previas; antes se indica cuántas faltan. Al final se compara la jornada completa del mismo modo.

**La actividad no se registra.** Para simplificar la jornada (decisiones 6 y 7 descartadas), la docente ya no marca qué está haciendo. Los eventos automáticos (§12.2) describen el patrón acústico, no la actividad.

**Al terminar**: el mismo orden que al empezar, sin los ejemplos de referencia: las dos pruebas acústicas con el texto a la vista (obligatorias), el esfuerzo (Borg CR10, obligatorio), la fatiga vocal (EVA, obligatoria), la sequedad y la molestia, y guardado. Una muestra rechazada por calidad no cuenta: hay que repetirla; una guardada con advertencia sí cuenta. En la vista técnica las pruebas acústicas y el esfuerzo no son obligatorios: si faltan, al iniciar o al guardar la jornada se avisa y se puede seguir. El resumen muestra duración, tiempo hablado, F0 mediana, cambio de fatiga, la comparación de la jornada, lo que marcó y el estado del envío, dicho como es: «guardada solo en este celular» si el envío no está activado; si lo está, «pendiente de envío» (se manda sola cuando hay conexión, por HTTPS, el resumen y los datos por trama, sin audio), «enviada» o «la base del estudio no la aceptó».

El celular no tiene Partitura: la barra de abajo ofrece «Jornada» y «Mi jornada», el resumen no ofrece verla y «Mi jornada» no muestra «Ver partitura». La Partitura vocal queda en la vista Computadora (§12.1). **Mi jornada** muestra la jornada elegida (carga acumulada y recuperación con avisos y calendario de §24) y la lista de jornadas guardadas en el celular con su estado de envío.

Las EVA y los códigos de la vista docente se escriben en los mismos campos que usa la vista técnica, así que ambas muestran siempre lo mismo.

### 12.7 Horario semanal

La docente carga su horario una sola vez (decisión del 2026-11-29): de lunes a viernes, la hora de inicio y de fin de la jornada y el inicio y el fin de cada recreo (hasta 8 por día), o «sin clases» para un día. La casilla «Todos los días iguales» usa el mismo horario para los cinco días; sin ella, se carga cada día. Cada horario tiene una fecha «vigente desde»: uno nuevo vale desde su fecha y las jornadas anteriores conservan el anterior. Cada jornada usa el horario de su día de la semana.

Se valida al guardar: horas HH:MM, cada jornada y cada recreo terminan después de empezar, y los recreos quedan dentro de la jornada, en orden y sin superponerse. Se guarda en el celular por código de docente (funciona sin conexión) y, con la cuenta de esa docente, en la base (`schedules`, §14.1): ella lo escribe con su consentimiento vigente, el analista de su escuela lo lee (y ve la barra en las partituras, sin guardarlo en su equipo) y la directora no. Si no se pudo enviar, se envía en la próxima lectura; un horario borrado en la base deja de mostrarse también desde el celular. Está en la vista técnica («Horario semanal») y en la vista docente (Mi jornada → «Mi horario»). Código: `src/store/schedule.js`, `src/store/schedule-store.js`, `src/ui/schedule-panel.js`.

## 13. Exportación de datos

La aplicación exporta un archivo CSV por trama. Debe incluir, como mínimo:

- timestamp;
- duración de trama;
- `F0`;
- nivel;
- SNR;
- periodicidad;
- score del hablante;
- decisión de voz;
- decisión de identidad;
- decisión de calidad;
- `Phi_k`;
- categoría final;
- motivo de rechazo;
- `H_k`;
- dosis sin memoria;
- dosis lineal;
- dosis potencial;
- dosis exponencial;
- dosis saturante;
- versión del algoritmo;
- parámetros usados;
- dosis de tiempo (`d_t`);
- dosis de ciclos (`d_c`);
- presión eficaz en Pa (`pressure_pa`) y nivel en dB SPL (`spl_db`), vacíos si la sesión no está calibrada.

Con calibración, los parámetros incluyen `calRefDbSpl` y `calCoefficient`. Tras la verificación posterior se agregan `calPostCoefficient`, `calDriftPct`, `calDriftDb` y `calWithinTolerance`, que se incluyen al exportar.

**Parámetros una sola vez (desde 0.8.0).** La columna `parameters` conserva su posición, pero solo la primera fila de datos trae el valor; en las demás filas la celda queda vacía. Los parámetros son los mismos para toda la sesión, así que para cada fila valen los de la primera. Antes de 0.8.0 se repetían en todas las filas, unos 500 caracteres por trama: en una jornada de 8 h el CSV y la memoria de la sesión pasaban de unos 490 MB a unos 140 MB con este cambio. Quien lea los parámetros de una fila cualquiera, por ejemplo después de filtrar, debe tomarlos de la primera fila. La versión del algoritmo (`algorithm_version`) permite distinguir ambos formatos.

Las columnas nuevas se agregan al final para no alterar la posición de las existentes.

**Exportación comprimida (opcional).** Por defecto se descarga el `.csv` sin comprimir. Con la casilla «Comprimir (.csv.gz)» se descarga el mismo CSV comprimido con gzip (`application/gzip`): al descomprimirlo es idéntico byte a byte al `.csv`, y una jornada de 8 h pasa de unos 148 MB a unos 26 MB. R (`read.csv`, `readr`) y pandas lo leen sin descomprimir; las planillas necesitan descomprimirlo antes. Si el navegador no tiene `CompressionStream`, la casilla queda deshabilitada; si la compresión falla, se descarga el `.csv` sin comprimir y se avisa. La exportación arma el archivo por bloques de 10 000 filas, sin un texto único del tamaño del documento.

La conservación de scores continuos permite recalcular decisiones con nuevos umbrales sin repetir la medición.

## 14. Privacidad

- El procesamiento se realiza localmente.
- El audio no se conserva por defecto.
- La evaluación acústica PRE–POST (§23) tampoco conserva audio: cada muestra se analiza en memoria y se borra. Solo se guardan medidas y dos espectros promediados (LTAS y cepstro medio), de los que no se puede reconstruir la voz ni lo dicho.
- La plantilla del hablante puede mantenerse en memoria o guardarse localmente.
- La plantilla debe considerarse un dato sensible.
- Para investigación con personas se requiere consentimiento informado y revisión ética.
- La base analítica debe utilizar identificadores codificados.
- Las jornadas guardadas contienen códigos, resúmenes y sus datos por trama (sin audio); quedan en el navegador del equipo y se pueden exportar o borrar desde la barra de datos. Las tramas bajadas de la base se borran del equipo al cerrar la sesión.
- Los tableros nunca muestran nombres, y Dirección no muestra ningún dato de menos de 3 docentes con ese valor (§12.4).

### 14.1 Base del estudio por roles

Diseño completo y decisiones: `odd/tasks/base-por-roles.md`. Esquema: `supabase/schema.sql`.

**Qué guarda la base.** Solo lo que se mide o se declara en cada jornada, identificado con códigos: la jornada (docente, escuela, aula, fecha, inicio, duración, equipo, versión, referencia A₀ y estado del micrófono), las **tramas primarias** (`vd-des-frames/1`, ver abajo), las encuestas PRE y POST (`self_reports`), la recuperación (`recovery_points`), las actividades que marca la docente (`workday_events`), los resultados de las pruebas de voz (`voice_tests`; su audio se borra en el celular y no se pueden recalcular) y su horario semanal (`schedules`, §12.7). Nunca audio ni la plantilla de la voz. Las dosis, H, la carga por minuto y los avisos automáticos no se guardan: cada tablero los calcula al leer, desde las tramas. La única excepción es `workday_metrics`, una caché de los resultados de cada jornada para Dirección (§12.4), que se puede borrar y regenerar desde las tramas; Analítica no la usa.

**Roles.** Cada persona entra con su correo y un enlace que le llega, sin contraseña. El responsable del estudio da de alta las cuentas, los códigos y los roles desde la consola de Supabase; los registros abiertos están desactivados. Las reglas de la base (RLS) deciden qué lee cada rol, aunque alguien la consulte por fuera de la app:

| Rol | Lee | Escribe |
|---|---|---|
| Docente | sus jornadas y todo lo que cuelga de ellas | sus jornadas, tramas y recuperación, solo con el consentimiento vigente; su aceptación o retiro del consentimiento |
| Directora | ninguna fila de jornadas: solo el resumen agregado de Dirección (y su propio rol y escuela) | nada |
| Analista | las jornadas de sus escuelas (o de todas) | nada |

Las pantallas siguen al rol: medir, la partitura y Mi jornada para todos; Dirección para directoras y analistas; Analítica solo para analistas. La URL de Supabase y la clave pública están en `src/app-config.js`; la clave secreta nunca va a la app.

**Envío.** Lo hace la docente con su cuenta, a `public.submit_workday` (formato `vd-des-upload/2`, `src/store/upload-contract.js`) y después las tramas en partes a `public.submit_frames`. Va por la cola de envío del celular, con reintentos: los errores de red, de sesión vencida o del servidor se reintentan; un rechazo de la base se marca como rechazado. Cada sesión usa una clave de envío al azar (`sessionUuid`), que no contiene el código de la docente. La jornada queda también en el celular. Las sesiones cerradas sin guardar conservan sus tramas en el autoguardado y se envían cuando se sabe quién es la cuenta.

**Consentimiento.** El panel de envío muestra la sección de datos del consentimiento (versión `vd-consent-datos-v4`, que agrega el CUIL convertido en código seudónimo y la vinculación con los exámenes médicos periódicos (§14.2); borrador a aprobar por el equipo y el comité de ética, `CONSENT_VERSION`). Tildar la casilla registra la aceptación en la base y activa el envío; destildarla lo retira y lo detiene. La base exige un consentimiento vigente de la misma versión para cada escritura de la docente. El celular recuerda el último consentimiento confirmado, para seguir poniendo en la cola lo que se guarda sin conexión; lo olvida al retirarlo, al cerrar la sesión o si la base dice que no hay. Cambiar lo que la app registra o envía exige una versión nueva del texto.

**Retiro.** `public.withdraw_participant(código)`, solo con la clave de servicio, borra todas las jornadas de ese código y lo que cuelga de ellas y sus horarios, y marca sus consentimientos como retirados.

**Datos primarios por trama (`vd-des-frames/1`).** Por cada trama: nivel de la RMS (20·log10, pasos de 0,005 dB), F0 (pasos de 0,1 Hz), las marcas V, W, Q y Φ, la categoría y el SNR; 6 bytes por trama. Por sesión: duración de trama, frecuencia de muestreo, pausas, escala de presión (coeficiente de calibración o A₀ de la voz propia), P₀, unidades y versión del algoritmo. Se comprimen con gzip y viajan en partes de menos de 2 MB. `src/stats/frame-recompute.js` las reproduce con las reglas del motor: con los parámetros de la grabación da las dosis guardadas; con otros, otra A₀ u otro q, lo que el motor hubiera dado.

**Migración desde 0.9.0.** `supabase/schema.sql` crea todo con nombres nuevos, así que convive con los objetos de 0.9.0. Cuando la app nueva esté publicada, `supabase/drop_v1.sql` (a mano) borra el envío viejo por token de escuela. La app borra del celular la configuración de 0.9.0, con su token.

### 14.2 CUIL, código seudónimo y vínculo con los exámenes médicos periódicos

Los exámenes médicos periódicos (EMP) se hacen en otro sistema, que identifica al trabajador con su CUIL. Para estudiar la dosimetría junto con los EMP a lo largo de los años, la jornada lleva un **código seudónimo** que sale del CUIL y no el CUIL:

- **En la app.** El trabajador escribe su CUIL en «CUIL Trabajador». La app controla los 11 dígitos y el dígito verificador (módulo 11) y lo envía una sola vez, por HTTPS y con su cuenta, a la Edge Function `seudonimo` (`supabase/functions/seudonimo`). La app guarda solo el código que vuelve, lo recuerda en el celular y borra el CUIL del campo. Vincular el CUIL necesita conexión y la sesión iniciada; después se mide sin conexión como siempre.
- **El código.** `T-` y los primeros 24 dígitos hexadecimales de HMAC-SHA256(clave, `vd-cuil-v1:` + CUIL). El mismo CUIL da siempre el mismo código. La clave está solo en el servidor (secreto `PSEUDONYM_KEY`) y la guarda el responsable del estudio: sin ella no se puede volver del código al CUIL, aunque los CUIL posibles sean pocos. Si la clave cambia o se pierde, los códigos nuevos dejan de coincidir con los viejos y se corta el seguimiento: hay que guardar una copia segura.
- **Quién lo obtiene.** La función responde solo a una cuenta de trabajador y solo si el código coincide con el de su cuenta; para cualquier otro CUIL responde «El CUIL no corresponde a tu cuenta» sin dar el código, así que no sirve para averiguar el código de otra persona. No guarda ni registra el CUIL.
- **Altas y vínculo con el EMP.** El responsable del estudio calcula el código con la misma clave en su equipo: `PSEUDONYM_KEY=… node scripts/seudonimo-cuil.mjs <CUIL>` para dar de alta la cuenta (`participants`, `members`), y `--csv emp.csv` para reemplazar la columna `cuil` de una exportación del EMP por `participant_id`. La clave se lee solo del entorno. Los analistas reciben los datos unidos por el código, sin CUIL.
- **CUIT y CIUO.** El CUIT del contrato identifica al empleador y se guarda tal cual como código del lugar de trabajo (si el empleador es una persona, por ejemplo un monotributista, el CUIT también la identifica). El CIUO-88 se guarda como código de 4 dígitos; la tabla con las descripciones (OIT, 390 grupos primarios) está en la app (`src/store/ciuo88.js`).

### 14.3 Altas de cuentas desde la app

El **responsable del estudio** (rol `lead` en `members`, sin lugar de trabajo ni código) crea las cuentas de trabajador y de dirección desde la pestaña **«Altas»** de la vista Computadora; la pestaña no existe en la vista Celular y solo aparece con ese rol (`odd/tasks/altas-responsable.md`). Los responsables y los analistas se crean solo desde la consola de Supabase.

- **Una persona:** correo, rol (Trabajador o Dirección), CUIL (solo trabajador), CUIT del contrato y nombre del lugar de trabajo (opcional).
- **Varias personas:** «Descargar planilla modelo (.xlsx)» trae la hoja «Altas», con las columnas `correo`, `cuil`, `cuit`, `lugar_de_trabajo` y `rol` (`trabajador` o `direccion`), y la hoja «Instrucciones». Se elige el archivo completado (.xlsx, CSV con `,` o `;`, o JSON); la pantalla muestra las filas con el CUIL tapado (solo los 3 últimos dígitos) y, al confirmar, las envía y las borra de la página. Cada fila tiene su resultado: «Alta hecha», «Ya estaba» o «Error» con el motivo.
- **API (`vd-altas/1`):** la Edge Function `altas` recibe `{ "format": "vd-altas/1", "redirectTo": "…", "rows": [{ "email", "cuil", "cuit", "workplace", "role": "worker" | "director" }] }`, hasta 200 filas por envío, con el token de un responsable, y responde `{ "format": "vd-altas-result/1", "results": [{ "row", "email", "status": "created" | "exists" | "error", "message" }] }`. Es el formato al que se conectará el sistema externo cuando se defina.
- **En el servidor:** la función comprueba que quien llama es responsable, valida cada fila, invita el correo (o usa la cuenta que ya existe), calcula el código seudónimo del CUIL con la misma clave que `seudonimo` y llama a `lead_register` (solo `service_role`), que crea el lugar de trabajo (CUIT), el código y el rol de una vez. Rechaza un CUIL que ya tiene cuenta con otro correo, un CUIL dado de alta con otro CUIT y un correo que ya es de otro trabajador. Nunca devuelve el CUIL ni el código. Si la invitación sale pero el alta falla, la cuenta queda sin rol hasta corregir la fila.
- **Publicar sin el CLI:** `node scripts/edge-single-file.mjs altas` arma la función en un solo archivo para pegar en el editor del panel («Verify JWT» desactivado: la función controla a quien llama).

## 15. Instalación y ejecución

La aplicación publicada se sirve desde Vercel con la rama `main` (`vercel.json`). Para correrla localmente:

1. Clonar el repositorio (`git clone`) o descargarlo.
2. Abrir una terminal dentro de la carpeta del proyecto.
3. Ejecutar:

```bash
npm start
```

o, sin npm, `python3 scripts/dev-server.py 8080`. El servidor envía `Cache-Control: no-store` para que el navegador no siga ejecutando módulos JavaScript viejos después de una actualización (con `python3 -m http.server` puede ocurrir). Las páginas HTML incluyen además `Clear-Site-Data: "cache"`, así que al abrir la aplicación se descarta lo que haya quedado en caché de un servidor anterior, sin que el usuario tenga que forzar la recarga.

4. Abrir en Chrome o Edge:

```text
http://localhost:8080/public/index.html
```

El acceso a micrófono requiere un contexto seguro. `localhost` es admitido por los navegadores modernos para pruebas locales.

## 16. Secuencia de uso

En el celular, la vista docente (§12.6) guía estos pasos uno por uno.

1. Conectar el micrófono externo.
2. Abrir la aplicación.
3. Autorizar el acceso al micrófono.
4. Seleccionar el dispositivo correcto.
5. Medir al menos cinco segundos de ambiente silencioso.
6. Calibrar la cadena con el tono de referencia si se utilizarán Pa o dB SPL (§5.1).
7. Mantener fija la posición del micrófono.
8. Enrolar la voz durante 10 a 20 segundos.
9. Sin calibración acústica: tomar la referencia vocal, 30 s de lectura del texto estándar en voz habitual (§10.1); la primera vez con ese celular y esa diadema, tres lecturas.
10. Revisar el score y el umbral de similitud.
11. Iniciar la medición.
12. Controlar SNR, atribución y calidad.
13. Finalizar la sesión.
14. Si la sesión fue calibrada, verificar la calibración con el mismo tono de referencia, sin cambiar la ganancia ni la posición.
15. Exportar el CSV.
16. Guardar la jornada y, a la mañana siguiente, registrar la fatiga en «Mi jornada»; si esa mañana empieza otra jornada, la fatiga del inicio la completa sola (§24).

## 17. Verificación

`npm test` corre las pruebas automatizadas con `node --test` (carpeta `tests/`). Al 2026-11-27 son 589 pruebas, todas aprobadas, que cubren:

- las cinco ecuaciones, el estado H, la normalización a la voz propia y las dosis convencionales;
- fonación y no fonación, F0 con señales sintéticas, rechazo de silencio, ruido de banda ancha, impulsos y tonos fuera de banda;
- construcción y comparación de perfiles de hablante con voces sintéticas;
- calibración acústica y su deriva;
- evaluación acústica PRE–POST, protocolo y control de calidad;
- registro, autoguardado, exportación CSV y recuperación;
- contrato de envío, cola, transporte, tramas primarias y su recálculo, y el SQL de referencia;
- estadística de los tableros, recálculo de dosis y vistas.

No están cubiertas por pruebas automatizadas: la captura con micrófono real, la interfaz completa en el navegador (se revisa a mano), los adaptadores de IndexedDB (se prueban sus equivalentes en memoria), la vista docente más allá de sus modelos, y la validación contra voces reales, Praat o un sonómetro (§20).

La versión 0.3 se entregó como ZIP verificado con 13 pruebas automatizadas; ese procedimiento ya no se usa.

## 18. Protocolo mínimo de prueba funcional

Realizar cinco condiciones con el mismo micrófono y posición:

1. Silencio.
2. Ruido ambiental sin voz.
3. Voz del hablante enrolado.
4. Voz de otra persona.
5. Voz enrolada con ruido superpuesto.

Resultados esperados:

- silencio: no debe incrementar las dosis;
- ruido: debe rechazarse sin incrementar las dosis;
- voz enrolada: debe incrementar fonación, `H` y dosis;
- voz ajena: debe clasificarse como no atribuida;
- voz con ruido: debe aceptarse solo si la calidad y la atribución superan los criterios.

## 19. Limitaciones

- La identificación no elimina todos los falsos positivos.
- Puede degradarse con voces similares, habla simultánea, música tonal, reverberación elevada, cambios de distancia, disfonía severa o micrófono desplazado.
- El nivel no es metrológico sin calibración.
- Los parámetros de los modelos no están clínicamente identificados.
- Las dosis no equivalen automáticamente a daño, riesgo o probabilidad de enfermedad.
- No existe todavía un límite permisible validado.
- Las zonas visuales son experimentales.
- La validación sintética no sustituye ensayos con personas ni validación externa.

## 20. Validación requerida

Antes de utilizar el sistema para decisiones médico-laborales se requiere:

- validación de `F0` contra referencia;
- sensibilidad y especificidad de fonación;
- falsa aceptación y falso rechazo del hablante;
- desempeño con distintos SNR;
- pruebas con habla simultánea;
- repetibilidad y deriva instrumental;
- identificación de parámetros;
- comparación de modelos por MAE, RMSE, AIC, BIC y validación agrupada por participante;
- validación externa en docentes y otros usuarios no incluidos en el ajuste;
- evaluación epidemiológica de la relación entre dosis y desenlaces vocales.

## 21. Criterio metodológico

El sistema debe describirse como un modelo dinámico candidato sujeto a identificación y validación experimental. Los cinco modelos se mantienen en paralelo para seleccionar el más simple que presente una mejora estable, reproducible y relevante fuera de muestra.

La salida correcta es un índice experimental de carga vocal calculada. No debe denominarse daño tisular, diagnóstico, incapacidad ni límite permisible hasta contar con evidencia específica.

## 22. Control de versiones

| Versión | Fecha | Cambio |
|---|---|---|
| 0.3 | 2026-11-04 | Identificación experimental del hablante, rechazo de ruido y cálculo multimodelo |
| Documento 1.0 | 2026-11-04 | Especificación integral del sistema v0.3 |
| 0.3.1 | 2026-11-13 | Anclaje común `f(H*) = f*` ligado a `beta` y dosis convencionales de tiempo y de ciclos |
| 0.3.2 | 2026-11-13 | Filtro pasa-altos de 50 Hz en la entrada; corte registrado en los parámetros exportados |
| 0.4.0 | 2026-11-18 | Calibración acústica con tono de referencia, deriva pre/post, presión en Pa y nivel en dB SPL en el CSV, `P_0 = 1 Pa` con calibración, y dosis de distancia `D_d` de Titze, Švec y Popolo (2003) |
| 0.5.0 | 2026-11-20 | Verificación de hablante calibrada por hablante (§6.2): enrolamiento guiado en voz normal y alta, puntaje relativo a la variabilidad propia, coherencia de F0 e histéresis |
| 0.6.0 | 2026-11-20 | Evaluación acústica PRE–POST (§23): /a/ sostenida y texto estándar analizados en memoria y borrados; F0, CPP/CPPS, HNR, LTAS, cepstro medio, jitter y shimmer exploratorios; EVA de esfuerzo, molestia y sequedad; registro `VOICE_ACOUSTIC_ASSESSMENT` |
| 0.7.0 | 2026-11-22 | Intensidad normalizada a la voz propia sin calibración (§10.1): `I = 1` a la voz normal del enrolamiento, dosis comparables entre celulares, `ownVoiceRefDbfs` en la jornada y en los CSV; `D_d` oculta en la interfaz |
| 0.8.0 | 2026-11-22 | Captura que avisa y pausa ante micrófono perdido, audio suspendido o página oculta, con wake lock; autoguardado periódico de la jornada con recuperación tras cierre inesperado (§12.2); `parameters` del CSV solo en la primera fila (§13); exportación del CSV por bloques de 10 000 filas, sin un texto único del tamaño del documento, y exportación optativa comprimida `.csv.gz` (§13); contrato de envío de resúmenes de jornada a una base analítica, con `sessionUuid` y `deviceId` optativos (§14.1) |
| 0.9.0 | 2026-11-25 | Referencia vocal estandarizada (§10.1): paso propio de 30 s de lectura del texto estándar en voz habitual, obligatorio sin calibración; `A_ref` = mediana de la fonación aceptada, con P10 y P90; `ownVoiceRef` y `capture` (estado del control automático de ganancia, supresión de ruido y cancelación de eco) en la jornada, los parámetros del CSV y el contrato de envío (§14.1). Hay que volver a ejecutar `supabase/workday_sync.sql` antes de enviar jornadas 0.9.0 |
| 0.9.0 (sin cambio de número) | 2026-11-25 | Recuperación después de la jornada (§24) con avisos; vista docente para el celular (§12.6) |
| 0.9.0 (sin cambio de número) | 2026-11-27 | Pruebas de voz obligatorias; esfuerzo con Borg CR10 (§23.1); serie por segundo `perSecond` y recálculo en Analítica con valores iniciales del motor (§12.5); datos primarios por trama `vd-des-frames/1` y su envío (§14.1); consentimiento de datos en la app (`vd-consent-datos-v2`). Documento 1.1 |
| 0.9.0 (sin cambio de número) | 2026-11-28 | Base del estudio por roles (§14.1): inicio de sesión con enlace por correo; docente, directora y analista con reglas en la base; envío con la cuenta de la docente (`vd-des-upload/2`) sin valores calculados, salvo la caché de Dirección; consentimiento `vd-consent-datos-v3` en la base; Mi jornada y Partitura desde la base (§12.3); Dirección solo con agregados de 3 docentes o más con dato (§12.4); Analítica desde la base con recálculo exacto desde las tramas, A₀ y q (§12.5). Documento 1.2 |
| 0.9.0 (sin cambio de número) | 2026-12-02 | Analítica (§12.5): personas (N), sesiones (n) y escuelas (J) por separado, con mediana de sesiones por persona y pérdidas por calidad; ICC de Dₖ, ΔF, T₉₀ y AUC_F con IC 95 % y componentes de varianza (documento 09) |
| 0.9.0 (sin cambio de número) | 2026-12-02 | Analítica (§12.5): versión del modelo, huellas de parámetros y de datos a la vista, e informe reproducible en JSON (`vd-analytics-report/1`) con métodos y limitaciones (documento 09, FR-ICC-09/10) |
| 0.9.0 (sin cambio de número) | 2026-12-02 | Analítica (§12.5): perfil semanal por día de la semana o por día medido, con la diferencia dentro de cada persona; pendientes dosis-respuesta dentro de cada persona y entre personas con IC 95 % (documento 09, FR-ICC-04/05) |
| 0.9.0 (sin cambio de número) | 2026-12-04 | Analítica (§12.5): la curva dosis-respuesta muestra la respuesta en % de casos: regresión logística con banda al 95 % y el % observado de jornadas caso por tramo de dosis; la regresión lineal queda como texto debajo |
| 0.9.0 (sin cambio de número) | 2026-12-02 | Vista técnica: la preparación deja la columna lateral y pasa a una pestaña «Preparación» con tarjetas numeradas (micrófono, ambiente, hablante, referencia vocal, códigos, evaluación PRE; umbral y calibración como ajustes opcionales; horario y envío a la base); las actividades se marcan arriba del panel en vivo; una pestaña «Cierre» reúne la evaluación POST, el cambio acústico y el guardado. Al iniciar se abre el panel en vivo y al finalizar, el cierre |
| 0.9.0 (sin cambio de número) | 2026-12-02 | Analítica (§12.5): ΔF primario y ΔE y ΔCPPS como desenlaces secundarios (decisión 4); D₀ rotulado como comparador, también en el informe (decisión 10); el recálculo exacto con q y A₀ rotulado como exploración fuera de MODEL_DK_v1.0 (decisión 3) |
| 0.9.0 (sin cambio de número) | 2026-12-12 | «Mi jornada» (§12.3), en las dos vistas: se quitan el panel «Eventos de la jornada» y las marcas de eventos del gráfico de la dosis acumulada; los eventos se siguen guardando |
| 0.9.0 (sin cambio de número) | 2026-12-12 | Vista Celular (§12.6): se quita la Partitura (pestaña, botón del resumen y «Ver partitura» en Mi jornada); queda en la vista Computadora |
| 0.9.0 (sin cambio de número) | 2026-12-12 | Velocidad vocal `V_v = D / T_j` (§12.3): en «Mi jornada» con el tiempo de la jornada del horario y la cobertura; en Analítica (§12.5), «Eje de la curva» para el % de casos sobre `V_v` y el panel «¿Dosis o velocidad vocal?» |
| 0.9.0 (sin cambio de número) | 2026-12-12 | «Mi jornada» (§12.3): panel «Desglose de la dosis» con tiempo, frecuencia media, intensidad media y peso de la carga reciente, cuyo producto es la dosis, comparados con el rango habitual P25–P75 de las jornadas anteriores de la persona |
| 0.9.0 (sin cambio de número) | 2026-12-12 | Las dosis convencionales `D_t` y `D_c` se muestran en pantalla: tarjetas «Dosis de tiempo» y «Dosis de ciclos» en la sesión de la vista técnica y en «Mi jornada», con su ecuación |
| 0.9.0 (sin cambio de número) | 2026-12-10 | Se retira la dosis de distancia `D_d` (§11.8): sin paso, tarjeta ni opción de gráfico, sin columna `d_d` en el CSV de tramas ni en el resumen; `doses.distance` queda siempre vacío. `D_t` y `D_c` no cambian |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Dosímetro de voz laboral, etapa 4: en el celular, «Tus datos» muestra un resumen de lo guardado con «Seguir con estos datos» y «Cambiar mis datos», y «Tu horario de hoy» se saltea si ya se guardó hoy en ese celular para esa persona; en la computadora, las pestañas se agrupan en «Medir» y «Resultados», y los botones de la sesión se ocultan en «Resultados» salvo mientras se mide |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Dosímetro de voz laboral, etapa 3: el horario cubre de lunes a domingo y cada pausa tiene tipo (recreo, refrigerio, aseo, necesidades fisiológicas, desayuno, almuerzo, merienda, cena, otra), hasta 12 por día; en Campo, el celular pide «Tu horario de hoy» (inicio, fin y pausas previstas) y lo guarda para la próxima vez; durante la medición, «Estoy en pausa» (con su tipo) y «Vuelvo al trabajo» marcan la pausa sin detener la medición: la dosis laboral cuenta toda la voz de la jornada (eventos `pausa` y `fin_pausa`). «Continuar la medición» queda solo para una captura que el celular pausó solo. Hay que volver a ejecutar `supabase/schema.sql` |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Dosímetro de voz laboral, etapa 2: tipo de trabajo de una lista cerrada más «Otra» con una palabra (`work` en la jornada, `workdays.work` en la base), elegido en las dos vistas; en el celular, «Tipo de medición»: Campo o Laboratorio con su condición, y el temporizador de laboratorio también en la pantalla de medición; Analítica filtra por trabajo, y el CSV y el informe llevan el trabajo y el modo. Hay que volver a ejecutar `supabase/schema.sql` |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Dosímetro de voz laboral (`odd/tasks/pantallas-voz-laboral.md`, etapa 1): las vistas pasan a llamarse «Celular» y «Computadora»; en pantalla, «Docente» pasa a «Participante», «Escuela» a «Lugar de trabajo» y «Aula» a «Sector»; el horario muestra trabajo (T) y pausas (P). Los códigos internos, la base y el texto del consentimiento (versionado) no cambian |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Modo laboratorio (§25): condición A-D de la sesión (`workdays.protocol`), temporizador de bloques con sonido, recuperación a +5, +15 y +30 min (`L5`, `L15`), y botón «Laboratorio» en Analítica con la comparación dentro de cada persona, la búsqueda del modelo con β e IC, y β por la curva de recuperación. Hay que volver a ejecutar `supabase/schema.sql` |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Analítica (§12.5): el recálculo desde la serie por segundo queda oculto por defecto detrás del enlace «Ver recálculo desde la serie por segundo» |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Analítica (§12.5): con «Sin diferencia con D0», los cortes de la búsqueda son los de D₀ y coinciden con los Niveles de acción (Dosis D₀, Desenlace «Caso funcional»); los Niveles de acción dicen su dosis, caso y muestra |
| 0.9.0 (sin cambio de número) | 2026-12-08 | Analítica (§12.5): una jornada por persona, la primera válida, por defecto en toda la estadística, la búsqueda automática y el informe (`dataset.sampling`); el selector «Muestra» permite ver todas las jornadas |
| 0.9.0 (sin cambio de número) | 2026-12-07 | Modelo general anidado (§11.6 bis) con los cinco modelos como casos particulares, y búsqueda automática del modelo y el corte en Analítica (§12.5): validación por personas dejadas afuera, parsimonia, ganancia frente a D₀ y estabilidad por remuestreo de personas; propone y no aplica; en el informe JSON (`results.modelSearch`) |
| 0.9.0 (sin cambio de número) | 2026-12-07 | Analítica (§12.5): el ICC, el perfil semanal y las pendientes dentro de cada persona y entre personas quedan ocultos por defecto detrás del enlace «Ver variabilidad, perfil semanal y efectos dentro y entre personas» |
| 0.9.0 (sin cambio de número) | 2026-12-07 | Analítica (§12.5): la evolución de la participación y las distribuciones de la dosis y del desenlace quedan ocultas por defecto detrás del enlace «Ver participación y distribuciones» |
| 0.9.0 (sin cambio de número) | 2026-12-07 | Simplificación: se quita «Marcar qué estoy haciendo» de la vista docente y el panel «Actividad en curso» de la vista técnica, con las listas «Lo que marcaste»; las decisiones 6 (categorías laborales) y 7 (situaciones de contexto) quedan descartadas. Los eventos marcados en jornadas anteriores se conservan |
| 0.9.0 (sin cambio de número) | 2026-12-07 | Caso funcional `CASE_FUNC_v0.1` (§24.6, decisión 5): ΔF ≥ 20 y a la mañana siguiente queda al menos la mitad del aumento; desenlace primario en Analítica y en el informe (`caseRule`). La recuperación solo pide la mañana siguiente (§24.1) y la fatiga PRE de una jornada nueva la completa en la anterior; los datos de demostración agregan una parte lenta de la fatiga |
| 0.9.0 (sin cambio de número) | 2026-12-02 | Referencia estable de la voz propia (§10.1, decisión 2 del protocolo): tres lecturas la primera vez con un celular y una diadema, dosis normalizadas a ella, la lectura diaria como covariable y análisis de sensibilidad; P25 y P75 en cada lectura; tabla `voice_baselines` y `workdays.own_voice_baseline` en la base. Hay que volver a ejecutar `supabase/schema.sql` |
| 0.9.0 (sin cambio de número) | 2026-12-13 | Códigos de la jornada (§12.2, §14.2; `odd/tasks/cuil-seudonimo-ciuo.md`): «Participante» pasa a «CUIL Trabajador», «Lugar de trabajo» a «CUIT Contrato» y «Trabajo» a «Puesto de trabajo»; «¿Cuál?» pasa a «CIUO», una lista de los 390 grupos primarios de la CIUO-88 (OIT) que se pide en todas las jornadas y guarda solo el código de 4 dígitos (`work.ciuo`, columna `work_ciuo`). El CUIL no se guarda: la Edge Function `seudonimo` lo convierte en un código `T-` + 24 hexadecimales (HMAC-SHA256 con una clave del servidor) para vincular la dosimetría con los exámenes médicos periódicos. Consentimiento `vd-consent-datos-v4` (borrador a aprobar por el equipo y el comité de ética) |
| 0.9.0 (sin cambio de número) | 2026-12-13 | Altas de cuentas (§14.3, `odd/tasks/altas-responsable.md`): rol responsable del estudio (`lead`); pestaña «Altas» solo en la vista Computadora; alta de a una o importada de la planilla modelo .xlsx, CSV o JSON `vd-altas/1`; Edge Function `altas` con `lead_register` y `user_id_by_email` (solo `service_role`); `scripts/edge-single-file.mjs` para publicar funciones desde el panel |

## 23. Evaluación acústica PRE–POST

Evaluación breve y estandarizada al comienzo y al final de la jornada, distinta de la dosimetría continua. Aporta una tercera fuente de datos, independiente de las otras dos:

| Dimensión | Qué mide | Variables |
|---|---|---|
| Exposición | Cómo se usó la voz | `D_k`, F0, intensidad, fonación, pausas |
| Respuesta subjetiva | Cómo percibe la persona su voz | ΔF (fatiga, EVA), ΔE (esfuerzo, Borg CR10 adaptada), sequedad, molestia |
| Respuesta acústica | Si cambió objetivamente la señal vocal | ΔCPPS, ΔHNR, ΔF0 y otras |

La salida se denomina **«Cambio acústico PRE–POST»**, nunca «fatiga»: un cambio acústico no equivale a fatiga, y puede haber fatiga sin cambio acústico detectable. Los valores se muestran de forma descriptiva y sin puntos de corte clínicos durante la fase experimental.

### 23.1 Protocolo

En PRE y en POST se repite exactamente lo mismo: las mismas preguntas, la misma vocal, el mismo texto, el mismo celular y micrófono, la misma distancia y postura boca–micrófono, y el mismo algoritmo.

1. Vocal /a/ sostenida, cómoda, a tono y volumen habituales: toma de 5 s.
2. Lectura del texto estándar en voz de clase: toma de 25 s. El texto lleva unos 20 s y el silencio final se descarta como pausa.
3. Esfuerzo para producir la voz: escala Borg CR10 adaptada (abajo).
4. Fatiga vocal: EVA 0–100, de «Sin fatiga vocal» a «Máxima fatiga vocal imaginable» (el protocolo decía «Cansancio de la voz», de «Voz completamente descansada» a «Máximo cansancio vocal imaginable»; cambiado el 2026-11-29 para usar el mismo término en la app, la hoja impresa y el análisis).
5. Sequedad de la garganta (EVA 0–100, de «Garganta nada seca / bien hidratada» a «Máxima sequedad imaginable») y molestia o irritación en la garganta (EVA 0–100, de «Ninguna molestia / Nada en absoluto» a «Máxima molestia imaginable»).

Las preguntas siguen el protocolo del proyecto (guion del evaluador y hoja de respuesta): se responden una vez por momento, después de las dos tareas, en ese orden y con su consigna en pantalla cada vez. La consigna del esfuerzo dice que se califica cuánto cuesta emitir el sonido, no qué tan fuerte suena la voz ni la fatiga general; la de la fatiga pide dejar de lado el esfuerzo recién calificado. Como en la app la docente responde sola, la consigna del esfuerzo dice «elegí la frase» donde el guion del evaluador dice «señalame o decime la frase».

**Esfuerzo (Borg CR10 adaptada).** La persona elige una de diez frases, sin ver números, y la app guarda el valor de la clave del protocolo:

| Frase | Valor |
|---|---|
| Ningún esfuerzo / Nada en absoluto | 0 |
| Extremadamente ligero (apenas perceptible) | 0,5 |
| Muy ligero | 1 |
| Ligero | 2 |
| Moderado | 3 |
| Algo fuerte | 4 |
| Fuerte | 5 |
| Muy fuerte | 7 |
| Extremadamente fuerte | 9 |
| Esfuerzo máximo absoluto | 10 |

Es una adaptación de la Borg CR10: en la original, «extremadamente fuerte» vale 10 y el máximo absoluto queda por encima de 10. Las distancias entre frases no son iguales, a propósito; el número sale de la clave. La clave en papel admite 6 y 8 cuando la persona expresa un esfuerzo intermedio; la app ofrece solo las diez frases de la hoja de respuesta, así que en la app no aparecen, pero un registro cargado desde papel los puede tener. ΔEsfuerzo = CR10 POST − CR10 PRE.

**Familiarización.** Antes de la primera toma PRE en un celular, la vista docente muestra una sola vez los tres ejemplos de referencia del esfuerzo (extremadamente ligero, moderado y máximo absoluto) y pide tocar «Entendido» para seguir.

Cada toma empieza con 1 s de silencio, que sirve de referencia de ruido. El micrófono debe estar conectado y libre: la toma no se puede hacer mientras se mide la jornada.

Texto estándar (`viento-norte-sol-v1`): redacción propia del proyecto de la fábula de Esopo «El viento norte y el sol», el pasaje que se usa en las ilustraciones fonéticas del Manual de la AFI.

> El viento norte y el sol discutían cuál de los dos era el más fuerte, cuando vieron pasar a un viajero envuelto en una capa. Acordaron que ganaría quien lograra que el viajero se la quitara. El viento sopló con toda su fuerza, pero cuanto más soplaba, más se abrigaba el viajero. Entonces el sol brilló con calor y el viajero, sofocado, se quitó la capa. Así, el viento tuvo que reconocer que el sol era el más fuerte.

### 23.2 Analizar y borrar

El dosímetro no graba voz. La toma existe solo en memoria. Con Web Workers se transfiere al hilo de análisis, de modo que la página deja de tenerla; al terminar se sobrescribe con ceros. Una toma cancelada también se borra. La toma nunca se escribe en el almacenamiento, en el CSV ni en la red. Cada resultado lleva `audioRetained = false`, y los registros que digan lo contrario se rechazan.

Como no se conserva audio, las medidas no se pueden recalcular si el algoritmo cambia. Por eso la versión del algoritmo y todos los parámetros de análisis se exportan con cada fila, y el método debe validarse contra Praat antes del uso de campo (§23.6). Se guardan además dos resúmenes promediados en el tiempo: el LTAS en bandas de 1/3 de octava desde 100 Hz, en dB relativos al total, y el cepstro suavizado medio entre 1 y 20 ms, cada 0,25 ms. Permiten recalcular algunas medidas espectrales y cepstrales, pero no el jitter ni el shimmer.

### 23.3 Medidas

El análisis se hace a 16 kHz (diezmado entero con filtro antialias); jitter y shimmer usan la frecuencia original de grabación.

| Medida | Método | Tarea |
|---|---|---|
| F0 media, mediana, DE (Hz y semitonos), p5–p95 y rango en semitonos | YIN del proyecto (70-500 Hz, ventanas de 40 ms cada 10 ms); se excluyen las pausas por nivel | /a/ y texto |
| Confianza de pitch | Periodicidad media de YIN en las tramas sonoras | /a/ y texto |
| CPP | Hillenbrand. Preénfasis desde 50 Hz, Hann de 3/60 s, paso de 2 ms, pico entre 1/330 y 1/60 s, recta de tendencia por mínimos cuadrados desde 1 ms hasta el final del cepstro; promedio por trama | /a/ y texto |
| CPPS | Igual que CPP, sobre el cepstro suavizado 10 ms en el tiempo y 1 ms en la quefrencia | /a/ y texto |
| HNR | Correlación cruzada normalizada al período local, en ventanas de 3 períodos: `10·log10(r/(1−r))` | /a/ y texto |
| Jitter local (%) | Marcas de ciclo por coincidencia de forma de onda, `mean|T_i − T_{i+1}| / mean T`, con los límites de Praat: 0,1-20 ms y factor 1,3 | Solo /a/, exploratorio |
| Shimmer local (%) | Amplitud pico a pico por ciclo, `mean|A_i − A_{i+1}| / mean A`, factor 1,6 | Solo /a/, exploratorio |
| Nivel | dBFS, o dB SPL si el micrófono está calibrado (§10) | /a/ y texto |

Se prioriza CPPS por sobre jitter y shimmer: estos dos exigen una señal periódica y solo son apropiados en la vocal sostenida.

### 23.4 Control de calidad inmediato

Una toma defectuosa se detecta en el momento y se pide repetirla, porque no queda audio para revisar después.

- SNR (nivel sonoro menos el nivel del silencio inicial): se rechaza por debajo de 20 dB y se advierte por debajo de 30 dB. El ruido se mide como el percentil 20 de las tramas del silencio inicial, sin sus primeros 150 ms. Así, el toque del botón o una voz que arranca un poco antes no cuentan como ruido de fondo. Si la voz ocupa la mitad o más del silencio inicial, el rechazo dice que se empezó antes de tiempo (`voice_in_lead_in`), en lugar de culpar al ruido. La interfaz pide silencio y muestra «¡Ahora!» al terminar ese segundo. El mensaje de rechazo informa el SNR medido.
- Saturación: se rechaza si más del 0,1 % de las muestras llega a fondo de escala.
- Voz mínima: 2 s sonoros en la /a/ y 5 s en el texto.

Las tomas rechazadas no se guardan. Las tomas con advertencia se guardan con esa marca.

### 23.5 Datos y exportación

El esfuerzo, las EVA y los resultados se guardan en el navegador durante el día, para que el PRE de la mañana siga disponible en el POST. Al guardar la jornada pasan al registro `vd-des-workday/1`, en el campo `assessment`: `effortBorg` (`pre` y `post`, valores de la clave o `null`), `vas` con `dryness` y `discomfort`, y los resultados; la fatiga sigue en `fatigue`. Los registros anteriores a la escala Borg tienen el esfuerzo como EVA 0–100 en `assessment.vas.effort`: siguen siendo válidos, pero no se comparan con `effortBorg`, porque son escalas distintas. Un estado del día guardado antes del cambio descarta su EVA de esfuerzo al recargarse. El CSV de resúmenes agrega `effort_borg_pre`, `effort_borg_post`, `dryness_pre`, `dryness_post`, `discomfort_pre` y `discomfort_post`. El botón «Exportar evaluación (CSV)» genera el registro VD-DES `VOICE_ACOUSTIC_ASSESSMENT`, con una fila por momento (PRE/POST) y tarea (VOWEL/SPEECH). Cada fila incluye las medidas, la calidad de señal, la versión del algoritmo, los parámetros de pitch y cepstrales, la frecuencia de muestreo, el micrófono, la calibración, `audio_retained`, el LTAS y el cepstro medio.

### 23.6 Validez y uso científico

- Los valores son los de esta implementación. ANAGRAF y Praat no dan valores intercambiables: coinciden en F0, pero difieren en jitter, shimmer y HNR, sobre todo en voces irregulares. Antes de comparar con normas publicadas hay que validar contra Praat, con grabaciones de laboratorio de voluntarios (concordancia, por ejemplo mediante CCI). Esa validación no se hace con docentes reales.
- En las señales sintéticas de prueba (`tests/voice-assessment.test.js` y `tests/voice-perturbation.test.js`):
  - el ruido agregado baja CPP y CPPS;
  - el HNR sigue al ruido agregado (±3 dB a 10 dB);
  - las pausas no alteran el CPPS;
  - un jitter de σ = 1 % se mide como 0,9 % y un shimmer de σ = 5 % como 4,1 %, porque cada ciclo medido mezcla dos ciclos sintéticos.
- El cambio ΔA = A_POST − A_PRE se estudia primero variable por variable (`D_k` → ΔF, ΔE, ΔCPPS, ΔHNR, ΔF0). Un índice combinado se construiría después, con coeficientes estimados en una cohorte de desarrollo y validados externamente, nunca con pesos arbitrarios.

## 24. Recuperación después de la jornada

La hipótesis del proyecto es `D_k` → fatiga relevante → recuperación insuficiente. ΔF solo describe el final de la jornada; dos jornadas con el mismo ΔF pueden recuperarse de forma muy distinta. Por eso, después de la jornada se registra la trayectoria de fatiga F(t).

### 24.1 Horarios fijos

Desde la regla de caso funcional `CASE_FUNC_v0.1` (§24.6, decisión 5 del protocolo), la app solo pide la **mañana siguiente**: es lo que necesita el caso y es lo que la docente responde. Los horarios de +30 min, +1 h, +2 h y +4 h ya no se ofrecen ni se avisan, pero siguen siendo válidos en los datos: los puntos ya registrados se conservan, se muestran y alimentan T₉₀ y AUC_F. Lo que sigue describe todos los horarios.

La docente registra la EVA de fatiga (0-100) en «Mi jornada», sin micrófono, en cinco horarios contados desde el fin de la jornada (`startedAt + durationS`): +30 min, +1 h, +2 h, +4 h y la mañana siguiente. Los horarios son fijos para que todas las jornadas tengan puntos comparables. Cada uno se abre 5 min antes de su hora y se cierra cuando se abre el siguiente; el de +4 h se cierra a las +6 h. La mañana siguiente es la primera franja de 05:00 a 12:00 (hora local) que sigue abierta a las +8 h: la del día siguiente tras un turno de día y la del mismo día tras un turno noche que termina de madrugada. Nunca se abre antes de las +8 h y dura al menos 4 h. Un horario no registrado queda como «No registrado»: no se completa después ni se interpola. Cada horario se registra una sola vez. Los horarios se eligieron según Hunter y Titze, que observaron cerca del 90 % de recuperación a las 4–6 h y recuperación completa a las 12–18 h; son provisionales.

Solo se registra en jornadas `live` y finalizadas. Cada punto se guarda tal cual en `fatigue.recovery`: `{ slot, at, minutes, value }`, con el horario (`R30`, `R60`, `R120`, `R240`, `NEXT`), la hora real, los minutos reales desde el fin de la jornada y la EVA. Volver a guardar la jornada conserva los puntos ya registrados. Al guardar una jornada nueva, su fatiga PRE se copia como punto `NEXT` de las jornadas anteriores de la misma persona medidas en este equipo cuya mañana siguiente estaba abierta, y sin registrar, a la hora de inicio de la nueva: la docente responde una sola vez. El registro sigue siendo `vd-des-workday/1`: el campo es optativo, los registros anteriores siguen siendo válidos y la base analítica lo recibe dentro de `fatigue`, sin cambios en el servidor.

### 24.2 Índices

Los índices no se guardan; se calculan a partir de los puntos, para poder recalcularlos si cambia su definición. Con t = 0 al fin de la jornada y F(0) = F_post:

- ΔF = F_post − F_pre;
- R(t) = (F_post − F(t)) / ΔF, la parte del aumento de fatiga ya recuperada;
- T₅₀ y T₉₀: primer tiempo en que R alcanza 0,5 y 0,9, con interpolación lineal entre puntos (R = 0 en t = 0);
- AUC_F = ∫ max(0, F(t) − F_pre) dt, de t = 0 al último punto, por trapecios, en EVA·h, junto con ese horizonte.

R, T₅₀ y T₉₀ requieren ΔF > 0; si la fatiga no subió, no hay nada que recuperar y quedan vacíos. Si un nivel no se alcanzó en el último punto, el tiempo queda censurado (se muestra como «> último horario»), nunca extrapolado. AUC_F depende del horizonte: solo se comparan jornadas con el mismo último horario. El CSV de resúmenes agrega `recovery_points`, `recovery_t50_min`, `recovery_t90_min`, `recovery_auc_f` y `recovery_horizon_min`.

### 24.3 Avisos

Una página web no puede despertar el celular por sí sola, así que hay dos canales, sin servidor:

- **Calendario.** En el panel de recuperación, «Agregar los horarios al calendario (.ics)» descarga un archivo iCalendar (RFC 5545) con un evento por horario pendiente, desde su hora hasta su cierre, y una alarma al comienzo. El calendario del celular avisa aunque la app esté cerrada. El archivo no lleva el código de la docente: el identificador de cada evento usa el `sessionUuid` o un hash del identificador de la jornada.
- **Notificación del navegador.** «Activar avisos del navegador» pide el permiso. Mientras la app está abierta, al llegar cada horario se muestra una notificación (si hay permiso) y siempre un mensaje dentro de la app. Si la página estuvo dormida, al volver a mostrarse avisa los horarios que llegaron y siguen abiertos. Cada horario se avisa una sola vez y nunca uno ya registrado. Algunos navegadores móviles solo notifican mediante un *service worker*; en ellos queda el mensaje dentro de la app y el calendario.

### 24.4 Desenlaces en Analítica

- **ΔF**: F_post − F_pre; caso si ΔF ≥ umbral.
- **AUC_F (0 a 4 h)**: el área de §24.2 sobre un horizonte fijo de 240 min, comparable entre jornadas. Necesita un registro desde los 235 min (el de +4 h se abre 5 min antes), cuyo valor se mantiene hasta los 240 min; un punto posterior a los 240 min se interpola. Caso si AUC_F ≥ umbral.
- **T₉₀**: un T₉₀ censurado no es un valor y queda fuera de la distribución y de la regresión. Para la ROC, una jornada es caso si no recuperó el 90 % en el umbral: con T₉₀ observado, si T₉₀ > umbral; con T₉₀ censurado, solo si se siguió al menos hasta el umbral (si no, queda sin clasificar). Si la fatiga no subió, no hay nada que recuperar y es control.

- **Caso funcional (`CASE_FUNC_v0.1`)**: ver §24.6. Es desenlace primario junto con ΔF; su valor continuo es la fatiga que queda a la mañana, F_mañana − F_pre.

### 24.5 Limitaciones

Los puntos dependen de que la docente registre en cada horario: una jornada con horarios no registrados tiene índices menos precisos o censurados. Los índices son descriptivos y los umbrales de caso son provisionales.

### 24.6 Caso funcional (decisión 5 del protocolo)

Regla `CASE_FUNC_v0.1`, provisional hasta congelarla junto con el modelo (decisión 10). Usa solo la EVA de fatiga en tres momentos: al empezar (PRE), al terminar (POST) y la mañana siguiente (`NEXT`). Nunca usa la dosis.

- **Caso**: ΔF = F_post − F_pre ≥ umbral (20 puntos) **y** F_mañana − F_pre ≥ 0,5 · ΔF, es decir, a la mañana siguiente queda al menos la mitad del aumento.
- **Control**: ΔF < umbral. Si la fatiga no subió lo suficiente, no hace falta la mañana.
- **Sin dato**: falta el PRE o el POST, o ΔF alcanzó el umbral y falta la mañana siguiente. Nunca se cuenta como control.

El umbral se ajusta en Analítica (`funcThreshold`); la proporción 0,5 es fija en esta versión. El esfuerzo (ΔE) y el cambio acústico (ΔCPPS) no entran en la regla: quedan como desenlaces secundarios para respaldarla. El informe de Analítica guarda la regla y su versión en `caseRule`. «Mi jornada» muestra la fatiga que queda a la mañana y si la jornada es caso.

## 25. Estudio de laboratorio (modo laboratorio)

El estudio de campo no separa bien la memoria de D₀: entre docentes, D₀ varía mucho y la dosis con memoria casi la sigue (correlación cercana a 0,98). En el laboratorio, cada persona lee **lo mismo** en todas sus sesiones y solo cambia **cómo se reparten las pausas**: D₀ queda casi igual, y si la fatiga cambia entre condiciones, D₀ no lo puede explicar y la memoria sí (`odd/tasks/modo-laboratorio.md`).

### 25.1 Condiciones

Sesiones de 60 min con 30 min de lectura en voz alta, al nivel objetivo indicado por el equipo:

| Condición | Lectura / descanso |
|---|---|
| A | 30 min seguidos y 30 min de descanso |
| B | 10 / 10 min, 3 veces |
| C | 2 / 2 min, 15 veces |
| D | 30 s / 30 s, 60 veces |

Cada persona hace las cuatro, una por día, con al menos 48 h entre sesiones, a la misma hora y en un orden repartido en cuadrado latino.

### 25.2 Medición

En la vista técnica, la tarjeta **Laboratorio** de Preparación activa el modo y elige la condición, que queda fija mientras se mide y se guarda con la jornada (`protocol: { mode: 'lab', condition }`, columna `workdays.protocol` en la base). Durante la sesión, el panel en vivo dice **«Leé»** o **«Descansá»** con el bloque y el tiempo que queda (del tiempo medido de la sesión), y suena en cada cambio. El PRE y el POST son los de siempre (§23). Después de una sesión de laboratorio, «Mi jornada» pide la fatiga a los **+5, +15 y +30 min** (`L5`, `L15`, `R30`; cada toma se abre 5 min antes y se cierra cuando se abre la siguiente) y la mañana siguiente; fuera del laboratorio no cambia nada (§24.1).

### 25.3 Análisis en Analítica

El botón **Laboratorio** cambia Analítica a las sesiones de laboratorio, todas las de cada persona; sin el botón, el análisis de campo las deja afuera. Muestra:

- **Condiciones dentro de cada persona:** para el desenlace elegido si es continuo (ΔF, ΔE o ΔCPPS; si no, ΔF), la media por condición y la diferencia con A dentro de cada persona, con IC 95 % t; y cuánto cambia D₀ frente a A, que debería ser casi nada.
- **Búsqueda del modelo en laboratorio (exploratoria):** la misma grilla del modelo general (§11.6 bis). Para cada modelo, el desenlace centrado en la media de cada persona se ajusta sobre el log de la dosis centrado igual, sin intercepto, y se mide el error en cada persona dejada afuera. Se elige el más simple a menos de un error estándar del mejor; la ganancia frente a D₀, la estabilidad y el **IC de β** salen de 200 remuestreos por persona. Hacen falta al menos 6 personas con dos sesiones o más.
- **β por la curva de recuperación:** la parte del aumento de fatiga que queda a los +5, +15 y +30 min, r(t) = (F(t) − F_pre)/ΔF, se ajusta a e^(−t/τ) por mínimos cuadrados de ln r sobre t sin intercepto; β = 1/τ, con IC por remuestreo de personas. Es una segunda estimación, independiente de la búsqueda.

El resto de Analítica se calcula con las sesiones de laboratorio. Todo es exploratorio y propone sin aplicar: `MODEL_DK_v1.0` no cambia. La confirmación se hace con un modelo mixto en R con los datos exportados. Con 12 personas simuladas, cuya fatiga seguía una memoria de β = 1/120 s⁻¹, la búsqueda encontró exactamente ese modelo, con estabilidad del 85 %.

