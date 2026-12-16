// @ts-check
/**
 * pumpingKitPresets.js
 * ---------------------------------------------------------------------------
 * Fuente Única de Verdad (SSOT) para la matriz TCO comparativa 5-5-4
 * en PumpingAssistantStratum2.astro (`GOLD-744` / `SLICE-RCB-03`).
 */

export const PUMPING_TCO_ROWS = Object.freeze([
  {
    metricEs: 'Plazo de Entrega',
    metricEn: 'International Lead Time',
    oemEs: '16 a 24 semanas (Flete marítimo y aduanas)',
    oemEn: '16 to 24 weeks (Ocean freight & customs)',
    reactiveEs: 'Órdenes de emergencia fragmentadas',
    reactiveEn: 'Fragmented emergency orders',
    smatEs: 'Suministro programado por lotes (Facturación fiscal nacional)',
    smatEn: 'Scheduled lot supply (Domestic tax invoice)',
  },
  {
    metricEs: 'Configuración de Juego de Desgaste',
    metricEn: 'Wet-End Lot Configuration',
    oemEs: 'Paquetes rígidos con refacciones de baja rotación',
    oemEn: 'Rigid bundles with slow-moving items',
    reactiveEs: 'Pieza suelta (holguras dispares al armar)',
    reactiveEn: 'Single part (mismatched wear clearances)',
    smatEs: 'Lotes balanceados (5 Impulsores + 5 Cuellos + 4 Volutas)',
    smatEn: 'Balanced lots (5 Impellers + 5 Throatbushes + 4 Volutes)',
  },
  {
    metricEs: 'Materiales de Desgaste',
    metricEn: 'Wear Materials',
    oemEs: 'Aleación estándar única',
    oemEn: 'Single standard alloy',
    reactiveEs: 'Fundición sin trazabilidad (<500 HB)',
    reactiveEn: 'Unverified casting (<500 HB)',
    smatEs: 'Alto Cromo Cr27% (≥650 HB), Hule Natural, Poliuretano y SiC',
    smatEn: 'High Chrome (≥650 HB), Rubber, Polyurethane & SiC',
  },
  {
    metricEs: 'Riesgo de Paro en Molino',
    metricEn: 'Mill Downtime Risk',
    oemEs: 'Alto capital de trabajo inmovilizado en tránsito',
    oemEn: 'High working capital tied up in transit',
    reactiveEs: 'Paro prolongado esperando cuello o impulsor',
    reactiveEn: 'Extended downtime waiting for throatbush or impeller',
    smatEs: 'Programación de lotes acoplada al desgaste real (5-5-4)',
    smatEn: 'Batch scheduling matched to actual wet-end wear (5-5-4)',
  },
]);
