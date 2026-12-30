/**
 * El catálogo: qué bloques existen, en qué documentos, con qué opciones y cómo
 * viene cada documento de fábrica.
 *
 * Es DATOS a propósito. El editor del panel se dibuja recorriendo esto —no
 * tiene un formulario escrito por bloque—, así que agregar un dato nuevo al
 * ticket es una entrada aquí más su dibujo en el motor, y el editor lo ofrece
 * solo. Con un formulario a mano por bloque, el editor y el motor habrían
 * empezado a discrepar el primer día.
 */

import type {
  BlockAlign,
  BlockSize,
  BlockType,
  DefinicionBloque,
  DocumentKind,
  TemplateBlock,
} from "./tipos";

/**
 * Los cuerpos, en lo que la impresora entiende.
 *
 * `ancho` es el que manda en el corte de palabras: a 2× entra la mitad de
 * caracteres por línea. `alto` solo estira, no quita columnas — por eso «Alta»
 * es la forma barata de destacar algo sin partirlo en dos líneas.
 *
 * ⚠️ «Pequeña» usa la fuente B de la impresora, que NO es igual en todos los
 * modelos: en unos son 42 columnas en 58mm, en otros no existe y sale la
 * normal. Las demás son `GS ! n`, que respetan todas.
 */
export const TAMANOS: Record<
  BlockSize,
  { nombre: string; ancho: number; alto: number; fuente: "A" | "B" }
> = {
  small: { nombre: "Pequeña", ancho: 1, alto: 1, fuente: "B" },
  normal: { nombre: "Normal", ancho: 1, alto: 1, fuente: "A" },
  tall: { nombre: "Alta", ancho: 1, alto: 2, fuente: "A" },
  wide: { nombre: "Ancha", ancho: 2, alto: 1, fuente: "A" },
  large: { nombre: "Grande", ancho: 2, alto: 2, fuente: "A" },
  huge: { nombre: "Enorme", ancho: 3, alto: 3, fuente: "A" },
};

/** En el orden en que el editor los enseña, de menor a mayor. */
export const TAMANOS_OFRECIDOS: readonly BlockSize[] = [
  "small",
  "normal",
  "tall",
  "wide",
  "large",
  "huge",
];

export const ALINEACIONES: Record<BlockAlign, string> = {
  left: "Izquierda",
  center: "Centro",
  right: "Derecha",
};

/** Estilos del bloque `separator`. */
export const ESTILOS_DE_SEPARADOR = [
  { value: "dashes", label: "Guiones  - - - -" },
  { value: "double", label: "Doble  = = = =" },
  { value: "dots", label: "Puntos  . . . ." },
  { value: "blank", label: "Línea en blanco" },
] as const;

const TODO = { size: true, bold: true, align: true } as const;

/**
 * Una definición por tipo de bloque, compartida por todos los documentos donde
 * aparece. Lo que cambia de un documento a otro —el texto del título, el cuerpo
 * de los platos— está en `ESQUELETOS`, no aquí.
 */
export const DEFINICIONES: Record<BlockType, DefinicionBloque> = {
  // ── Encabezado ──
  logo: {
    type: "logo",
    nombre: "Logo",
    descripcion: "La foto de perfil del negocio, en blanco y negro. Si no hay, no sale.",
    grupo: "Encabezado",
    admite: { align: true },
    opciones: [
      {
        key: "width",
        label: "Tamaño del logo",
        tipo: "select",
        opciones: [
          { value: "small", label: "Pequeño" },
          { value: "medium", label: "Mediano" },
          { value: "large", label: "Grande" },
        ],
        porDefecto: "medium",
      },
      {
        key: "position",
        label: "Dónde va",
        tipo: "select",
        opciones: [
          { value: "top", label: "Arriba" },
          { value: "side", label: "Al costado de los datos" },
        ],
        porDefecto: "top",
      },
    ],
  },
  business_name: {
    type: "business_name",
    nombre: "Nombre del negocio",
    descripcion: "El nombre con el que el negocio se presenta en el ticket.",
    grupo: "Encabezado",
    obligatorio: ["electronico"],
    admite: TODO,
  },
  title: {
    type: "title",
    nombre: "Título del documento",
    descripcion: "Qué es este papel: COMANDA, PRECUENTA, CIERRE DE CAJA.",
    grupo: "Encabezado",
    admite: { ...TODO, text: true },
  },

  // ── Negocio ──
  address: {
    type: "address",
    nombre: "Dirección",
    descripcion: "La dirección del negocio. Si no hay, no sale.",
    grupo: "Negocio",
    admite: { ...TODO, label: true },
  },
  phone: {
    type: "phone",
    nombre: "Teléfono",
    descripcion: "El teléfono del negocio. La etiqueta se puede cambiar a WSP.",
    grupo: "Negocio",
    admite: { ...TODO, label: true },
  },
  business_document: {
    type: "business_document",
    nombre: "RUC del negocio",
    descripcion: "El documento tributario del negocio. Si no hay, no sale.",
    grupo: "Negocio",
    // En una boleta o factura es el RUC del emisor: SUNAT lo exige impreso.
    obligatorio: ["electronico"],
    admite: { ...TODO, label: true },
  },

  // ── Pedido ──
  order_number: {
    type: "order_number",
    nombre: "Número de orden",
    descripcion: "El código del pedido.",
    grupo: "Pedido",
    admite: { ...TODO, label: true },
    opciones: [
      {
        key: "format",
        label: "Cuánto del número",
        ayuda:
          "El código completo lleva la fecha y un sufijo. El corto es solo el número del día.",
        tipo: "select",
        opciones: [
          { value: "full", label: "Completo  #20261008-0027-509528" },
          { value: "short", label: "Corto  #0027" },
        ],
        porDefecto: "full",
      },
    ],
  },
  date: {
    type: "date",
    nombre: "Fecha y hora",
    descripcion: "Cuándo se creó el pedido. En la boleta y la factura, su fecha de emisión.",
    grupo: "Pedido",
    obligatorio: ["electronico"],
    admite: { ...TODO, label: true },
    opciones: [
      {
        key: "format",
        label: "Qué se muestra",
        tipo: "select",
        opciones: [
          { value: "datetime", label: "Fecha y hora" },
          { value: "date", label: "Solo fecha" },
          { value: "time", label: "Solo hora" },
        ],
        porDefecto: "datetime",
      },
      {
        key: "clock",
        label: "Formato de la hora",
        ayuda: "El de 12 horas es el que se dice en el mostrador; el de 24 ocupa menos.",
        tipo: "select",
        opciones: [
          { value: "12", label: "12 horas  4:38 PM" },
          { value: "24", label: "24 horas  16:38" },
        ],
        porDefecto: "12",
      },
    ],
  },
  table_service: {
    type: "table_service",
    nombre: "Mesa o tipo de servicio",
    descripcion: "«Mesa 6» si es en mesa; si no, «Para llevar» o «Delivery».",
    grupo: "Pedido",
    admite: { ...TODO, label: true },
  },
  customer: {
    type: "customer",
    nombre: "Cliente",
    descripcion: "El nombre del cliente, cuando el pedido lo tiene.",
    grupo: "Pedido",
    admite: { ...TODO, label: true },
  },
  delivery_address: {
    type: "delivery_address",
    nombre: "Dirección de entrega",
    descripcion: "A dónde se lleva un pedido a domicilio. En los demás pedidos no sale.",
    grupo: "Pedido",
    admite: { ...TODO, label: true },
  },
  attendant: {
    type: "attendant",
    nombre: "Quién atiende",
    descripcion: "El mozo o cajero que tomó el pedido.",
    grupo: "Pedido",
    admite: { ...TODO, label: true },
  },
  order_notes: {
    type: "order_notes",
    nombre: "Notas del pedido",
    descripcion: "La nota general del pedido. Si no hay, no sale.",
    grupo: "Pedido",
    admite: { ...TODO, label: true },
  },

  // ── Platos ──
  items: {
    type: "items",
    nombre: "Platos",
    descripcion: "La lista de lo pedido, con cantidades.",
    grupo: "Platos",
    obligatorio: ["electronico"],
    // Sin `align`: es una tabla, y alinearla a la derecha no describe nada.
    admite: { size: true, bold: true },
    opciones: [
      {
        key: "showItemNotes",
        label: "Notas de cada plato",
        tipo: "boolean",
        porDefecto: true,
      },
      {
        key: "showRoundHeader",
        label: "Encabezado de ronda",
        ayuda: "«RONDA 1», «RONDA 2 (BARRA)». Separa lo que salió junto.",
        tipo: "boolean",
        porDefecto: true,
        solo: ["comanda"],
      },
      {
        key: "showUnitPrice",
        label: "Precio por unidad",
        ayuda: "Añade «c/u S/ 10.00» cuando se piden varios del mismo.",
        tipo: "boolean",
        porDefecto: false,
        solo: ["precuenta", "comprobante", "electronico"],
      },
    ],
  },

  // ── Importes ──
  subtotal: {
    type: "subtotal",
    nombre: "Subtotal",
    descripcion: "El importe antes de descuentos e impuestos.",
    grupo: "Importes",
    admite: { size: true, bold: true, label: true },
  },
  discount: {
    type: "discount",
    nombre: "Descuento",
    descripcion: "Solo sale cuando el pedido tiene descuento.",
    grupo: "Importes",
    admite: { size: true, bold: true, label: true },
  },
  tax: {
    type: "tax",
    nombre: "Impuesto",
    descripcion: "Solo sale cuando el pedido lo trae desglosado.",
    grupo: "Importes",
    admite: { size: true, bold: true, label: true },
  },
  total: {
    type: "total",
    nombre: "Total",
    descripcion: "Lo que se cobra.",
    grupo: "Importes",
    admite: { ...TODO, label: true },
  },
  payments: {
    type: "payments",
    nombre: "Pagos por método",
    descripcion: "Cuánto se pagó con cada método. Solo sale si se pagó con más de uno.",
    grupo: "Importes",
    admite: TODO,
  },
  electronic_document: {
    type: "electronic_document",
    nombre: "Comprobante electrónico",
    descripcion: "El número de la boleta o factura emitida, y su estado.",
    grupo: "Pedido",
    admite: { ...TODO },
  },
  legal_notice: {
    type: "legal_notice",
    nombre: "Aviso: no es comprobante",
    descripcion:
      "Aclara que la precuenta no es comprobante de pago. No se puede ocultar.",
    grupo: "Importes",
    obligatorio: true,
    admite: { size: true, bold: true, align: true, text: true },
  },

  // ── Boleta y factura electrónica ──
  fiscal_title: {
    type: "fiscal_title",
    nombre: "Tipo y número del comprobante",
    descripcion:
      "«BOLETA DE VENTA ELECTRÓNICA» o «FACTURA ELECTRÓNICA» y su serie y número (B001-00000015). Es obligatorio.",
    grupo: "Encabezado",
    obligatorio: ["electronico"],
    admite: TODO,
  },
  fiscal_customer: {
    type: "fiscal_customer",
    nombre: "Cliente del comprobante",
    descripcion:
      "Su documento (DNI, RUC…) y su nombre. Una boleta sin cliente dice «PÚBLICO EN GENERAL». Es obligatorio.",
    grupo: "Pedido",
    obligatorio: ["electronico"],
    admite: { ...TODO, label: true },
    opciones: [
      {
        key: "showAddress",
        label: "Dirección del cliente",
        ayuda: "En una factura va impresa; en una boleta casi nunca existe.",
        tipo: "boolean",
        porDefecto: true,
      },
    ],
  },
  fiscal_totals: {
    type: "fiscal_totals",
    nombre: "Totales del comprobante",
    descripcion:
      "Op. gravada, exonerada e inafecta (solo si hay), descuento, IGV y TOTAL. Es obligatorio.",
    grupo: "Importes",
    obligatorio: ["electronico"],
    admite: { size: true, bold: true },
  },
  amount_in_words: {
    type: "amount_in_words",
    nombre: "Monto en letras",
    descripcion: "«SON: QUINCE CON 00/100 SOLES». SUNAT lo exige. Es obligatorio.",
    grupo: "Importes",
    obligatorio: ["electronico"],
    admite: { ...TODO, label: true },
  },
  payment_method: {
    type: "payment_method",
    nombre: "Forma de pago",
    descripcion: "Cómo se pagó: efectivo, tarjeta, Yape. Si no se sabe, no sale.",
    grupo: "Importes",
    admite: { ...TODO, label: true },
  },
  sunat_qr: {
    type: "sunat_qr",
    nombre: "Código QR de SUNAT",
    descripcion:
      "El QR con el que se consulta el comprobante, centrado y de al menos 2 cm. Es obligatorio.",
    grupo: "Fiscal",
    obligatorio: ["electronico"],
    // Sin tamaño ni negrita: el QR no es texto, y su tamaño lo fija SUNAT.
    admite: {},
  },
  sunat_hash: {
    type: "sunat_hash",
    nombre: "Resumen (hash) de la firma",
    descripcion: "El código de resumen de la firma digital. Es obligatorio.",
    grupo: "Fiscal",
    obligatorio: ["electronico"],
    admite: { ...TODO, label: true },
  },
  fiscal_status: {
    type: "fiscal_status",
    nombre: "Estado en SUNAT",
    descripcion: "«Aceptada por SUNAT». Si el estado no se sabe, no sale.",
    grupo: "Fiscal",
    admite: { ...TODO, label: true },
  },
  fiscal_legend: {
    type: "fiscal_legend",
    nombre: "Leyenda de representación impresa",
    descripcion:
      "«Representación impresa de la boleta de venta electrónica», «Consulte en www.sunat.gob.pe» y dónde la descarga el cliente. Es obligatoria.",
    grupo: "Fiscal",
    obligatorio: ["electronico"],
    admite: { size: true, bold: true, align: true },
  },

  // ── Cierre de caja ──
  cash_box: {
    type: "cash_box",
    nombre: "Caja",
    descripcion: "El nombre de la caja que se cierra.",
    grupo: "Caja",
    admite: { ...TODO, label: true },
  },
  opening: {
    type: "opening",
    nombre: "Apertura",
    descripcion: "Cuándo se abrió la caja y quién la abrió.",
    grupo: "Caja",
    admite: { size: true, bold: true, label: true },
  },
  closing: {
    type: "closing",
    nombre: "Cierre",
    descripcion: "Cuándo se cerró la caja y quién la cerró.",
    grupo: "Caja",
    admite: { size: true, bold: true, label: true },
  },
  sales_by_method: {
    type: "sales_by_method",
    nombre: "Ventas por método de pago",
    descripcion: "Cuánto entró por efectivo, Yape, tarjeta y los demás.",
    grupo: "Caja",
    admite: { size: true, bold: true, label: true },
    opciones: [
      {
        key: "showTotal",
        label: "Total vendido",
        tipo: "boolean",
        porDefecto: true,
      },
    ],
  },
  movements: {
    type: "movements",
    nombre: "Detalle de egresos e ingresos",
    descripcion: "En qué se fue cada egreso: hora, motivo e importe.",
    grupo: "Caja",
    admite: { size: true, bold: true },
    opciones: [
      { key: "showExpenses", label: "Egresos", tipo: "boolean", porDefecto: true },
      { key: "showIncome", label: "Ingresos", tipo: "boolean", porDefecto: true },
      { key: "showTime", label: "Hora de cada uno", tipo: "boolean", porDefecto: true },
      {
        key: "group",
        label: "Cómo se listan",
        ayuda:
          "Uno por uno gasta una línea por movimiento. Por categoría resume un día con muchos.",
        tipo: "select",
        opciones: [
          { value: "none", label: "Uno por uno" },
          { value: "category", label: "Sumados por categoría" },
        ],
        porDefecto: "none",
      },
    ],
  },
  cash_count: {
    type: "cash_count",
    nombre: "La cuenta del cajón",
    descripcion:
      "Caja inicial, más ventas en efectivo e ingresos, menos egresos: cuánto debe haber, y cuánto se contó.",
    grupo: "Caja",
    admite: { size: true, bold: true, label: true },
    opciones: [
      {
        key: "showSigns",
        label: "Signos + y −",
        ayuda: "Muestra la suma línea por línea en vez de solo los importes.",
        tipo: "boolean",
        porDefecto: true,
      },
    ],
  },
  result: {
    type: "result",
    nombre: "Resultado del arqueo",
    descripcion: "Si el cajón cuadra, y si no, cuánto falta o sobra.",
    grupo: "Caja",
    admite: TODO,
    opciones: [
      {
        key: "style",
        label: "Cómo se dice",
        tipo: "select",
        opciones: [
          { value: "words", label: "Con palabras  FALTA S/ 2.50" },
          { value: "difference", label: "Como diferencia  DIFERENCIA S/ -2.50" },
        ],
        porDefecto: "words",
      },
    ],
  },
  orders_list: {
    type: "orders_list",
    nombre: "Comandas del turno",
    descripcion: "Los pedidos que pasaron por esta caja.",
    grupo: "Caja",
    admite: { size: true, bold: true },
    opciones: [
      {
        key: "mode",
        label: "Cuánto detalle",
        ayuda: "La lista gasta una línea por pedido: es lo que más papel consume.",
        tipo: "select",
        opciones: [
          { value: "count", label: "Solo cuántas fueron" },
          { value: "list", label: "Una línea por pedido" },
        ],
        porDefecto: "count",
      },
    ],
  },
  printed_at: {
    type: "printed_at",
    nombre: "Fecha de impresión",
    descripcion: "Cuándo se imprimió este papel.",
    grupo: "Caja",
    admite: { ...TODO, label: true },
  },
  signature: {
    type: "signature",
    nombre: "Línea de firma",
    descripcion: "Un espacio y una raya para que firme quien cierra.",
    grupo: "Caja",
    admite: { label: true },
  },

  // ── Extras ──
  text: {
    type: "text",
    nombre: "Texto libre",
    descripcion: "Una frase propia: el agradecimiento, la clave del wifi, un aviso.",
    grupo: "Extras",
    repetible: true,
    admite: { ...TODO, text: true },
  },
  separator: {
    type: "separator",
    nombre: "Separador",
    descripcion: "Una raya de lado a lado, o una línea en blanco.",
    grupo: "Extras",
    repetible: true,
    admite: {},
    opciones: [
      {
        key: "style",
        label: "Estilo",
        tipo: "select",
        opciones: ESTILOS_DE_SEPARADOR.map((e) => ({ ...e })),
        porDefecto: "dashes",
      },
    ],
  },
};

/** Qué bloques existen en cada documento. Una comanda no cobra. */
const DE_PEDIDO: BlockType[] = [
  "business_name",
  "title",
  "order_number",
  "date",
  "table_service",
  "customer",
  "delivery_address",
  "attendant",
  "order_notes",
  "items",
  "text",
  "separator",
];
const DE_COBRO: BlockType[] = [
  ...DE_PEDIDO,
  "address",
  "phone",
  "business_document",
  "subtotal",
  "discount",
  "tax",
  "total",
];

export const BLOQUES_DE: Record<DocumentKind, readonly BlockType[]> = {
  comanda: DE_PEDIDO,
  precuenta: ["logo", ...DE_COBRO, "legal_notice"],
  comprobante: ["logo", ...DE_COBRO, "payments", "electronic_document"],
  electronico: [
    "logo",
    "business_name",
    "address",
    "phone",
    "business_document",
    "fiscal_title",
    "order_number",
    "date",
    "table_service",
    "attendant",
    "fiscal_customer",
    "items",
    "fiscal_totals",
    "amount_in_words",
    "payment_method",
    "sunat_qr",
    "sunat_hash",
    "fiscal_status",
    "fiscal_legend",
    "text",
    "separator",
  ],
  cierre: [
    "business_name",
    "title",
    "cash_box",
    "opening",
    "closing",
    "sales_by_method",
    "movements",
    "cash_count",
    "result",
    "orders_list",
    "printed_at",
    "signature",
    "text",
    "separator",
  ],
};

/** Un bloque del esqueleto: el tipo y lo que se aparta del bloque pelado. */
type Semilla = { type: BlockType } & Partial<Omit<TemplateBlock, "id" | "type">>;

/**
 * El logo entra apagado: los negocios que ya imprimen no pidieron que su ticket
 * cambie, y cada uno lo enciende en el editor.
 */
const LOGO_APAGADO: Semilla = { type: "logo", align: "center", visible: false };

const sep = (style: string): Semilla => ({ type: "separator", options: { style } });

/**
 * Cómo viene cada documento de fábrica.
 *
 * El orden importa dos veces: es el del ticket por defecto, y es el que usa
 * `leerPlantilla` para saber DÓNDE meter un bloque que una plantilla guardada
 * todavía no conoce.
 */
export const ESQUELETOS: Record<DocumentKind, readonly Semilla[]> = {
  comanda: [
    { type: "business_name", size: "large", bold: true, align: "center" },
    { type: "title", text: "COMANDA", bold: true, align: "center" },
    { type: "order_number", label: "Orden", bold: true, align: "center" },
    { type: "date", align: "center", options: { format: "time" } },
    { type: "table_service", align: "center" },
    { type: "customer", label: "Cliente", align: "center", visible: false },
    /**
     * La dirección va con los datos del pedido y antes de las notas: quien arma
     * el reparto la busca ahí. Visible de fábrica porque solo sale cuando el
     * pedido es a domicilio y la trae.
     */
    { type: "delivery_address", label: "Dirección", align: "center" },
    { type: "attendant", label: "Atiende", align: "center" },
    /**
     * Las notas van ANTES que los platos: «cliente con prisa», «alergia al
     * maní» es contexto para todo lo que viene después. Leerla al final, con
     * los platos ya emplatados, no sirve.
     */
    { type: "order_notes", label: "Notas" },
    /**
     * Los platos al doble: es lo único que la cocina lee de lejos, con el
     * ticket colgado. El resto es apoyo y agrandarlo solo gasta papel.
     */
    { type: "items", size: "large", bold: true },
  ],
  precuenta: [
    LOGO_APAGADO,
    { type: "business_name", size: "large", bold: true, align: "center" },
    { type: "title", text: "** PRECUENTA **", bold: true, align: "center" },
    { type: "order_number", label: "Orden", align: "center" },
    { type: "date", label: "Fecha", align: "center" },
    { type: "address", align: "center" },
    { type: "phone", label: "Tel", align: "center" },
    { type: "business_document", label: "RUC", align: "center" },
    { type: "table_service", align: "center" },
    { type: "customer", label: "Cliente", align: "center" },
    { type: "delivery_address", label: "Dirección", align: "center" },
    { type: "attendant", label: "Atiende", align: "center" },
    sep("dashes"),
    { type: "items" },
    { type: "order_notes", label: "Notas" },
    sep("dashes"),
    { type: "subtotal", label: "Subtotal", visible: false },
    { type: "discount", label: "Descuento", visible: false },
    { type: "tax", label: "IGV", visible: false },
    { type: "total", label: "TOTAL", bold: true, align: "right" },
    {
      type: "legal_notice",
      text: "PRECUENTA\nNo es comprobante de pago",
      bold: true,
      align: "center",
    },
    { type: "text", text: "Gracias por su preferencia.", align: "center" },
  ],
  comprobante: [
    LOGO_APAGADO,
    { type: "business_name", size: "large", bold: true, align: "center" },
    { type: "title", text: "TICKET DE VENTA", bold: true, align: "center", visible: false },
    { type: "order_number", label: "Orden", align: "center" },
    { type: "date", label: "Fecha", align: "center" },
    { type: "address", align: "center" },
    { type: "phone", label: "Tel", align: "center" },
    { type: "business_document", label: "RUC", align: "center" },
    { type: "table_service", align: "center" },
    { type: "customer", label: "Cliente", align: "center" },
    { type: "delivery_address", label: "Dirección", align: "center" },
    { type: "electronic_document", align: "center" },
    { type: "attendant", label: "Atiende", align: "center" },
    sep("dashes"),
    { type: "items" },
    { type: "order_notes", label: "Notas" },
    sep("dashes"),
    { type: "subtotal", label: "Subtotal", visible: false },
    { type: "discount", label: "Descuento", visible: false },
    { type: "tax", label: "IGV", visible: false },
    { type: "total", label: "TOTAL", bold: true, align: "right" },
    { type: "payments", align: "right" },
    { type: "text", text: "Gracias por su preferencia.", align: "center" },
  ],
  /**
   * La boleta y la factura salen SIEMPRE con plantilla, sin clásico: no hay un
   * diseño anterior que respetar (la hoja HTML de la web era el único) y lo que
   * lleva el papel lo manda SUNAT, no el gusto del negocio. Se lee en el mismo
   * orden que el PDF y la página del comprobante: quién vende, qué documento es,
   * a quién, qué compró, cuánto y dónde se consulta. El blanco separa y las
   * rayas quedan solo para el detalle.
   */
  electronico: [
    LOGO_APAGADO,
    { type: "business_name", size: "large", bold: true, align: "center" },
    { type: "business_document", label: "RUC", align: "center" },
    { type: "address", align: "center" },
    { type: "phone", label: "Tel", align: "center" },
    sep("blank"),
    { type: "fiscal_title", bold: true, align: "center" },
    sep("blank"),
    { type: "date", label: "Fecha", align: "left" },
    { type: "fiscal_customer", label: "Cliente", align: "left" },
    { type: "order_number", label: "Pedido", align: "left", options: { format: "short" } },
    { type: "table_service", align: "left" },
    { type: "attendant", label: "Atiende", align: "left" },
    sep("dashes"),
    // Con precio por unidad: es la columna P.U. de la hoja HTML. Sin notas por
    // plato: la boleta no las llevaba, y son del cocinero, no del cliente.
    { type: "items", options: { showUnitPrice: true, showItemNotes: false } },
    sep("dashes"),
    { type: "fiscal_totals" },
    sep("blank"),
    { type: "amount_in_words", label: "Son" },
    { type: "payment_method", label: "Pago" },
    sep("blank"),
    { type: "sunat_qr" },
    { type: "fiscal_status", align: "center", bold: true },
    // En pequeño: tiene que estar, pero nadie lo lee en la mesa.
    { type: "fiscal_legend", size: "small", align: "center" },
    { type: "sunat_hash", label: "Hash", size: "small", align: "center" },
    // Apagado: la hoja HTML solo llevaba el pie si el negocio lo configuraba.
    { type: "text", text: "Gracias por su preferencia.", align: "center", visible: false },
  ],
  /**
   * El cierre es una cuenta que se lee de arriba abajo, en dos preguntas que no
   * hay que mezclar: cuánto se vendió, y si cuadra el cajón. La segunda es solo
   * de efectivo —tarjeta y Yape no pasan por el cajón— y por eso va en su
   * propio bloque, con la suma a la vista.
   */
  cierre: [
    { type: "business_name", size: "large", bold: true, align: "center" },
    { type: "title", text: "CIERRE DE CAJA", bold: true, align: "center" },
    { type: "cash_box", label: "Caja", align: "center" },
    { type: "opening", label: "Abre" },
    { type: "closing", label: "Cierra" },
    sep("double"),
    { type: "sales_by_method", label: "VENTAS DEL TURNO" },
    sep("double"),
    // Don Cevichon eligio ver cada egreso en el papel: es lo que explica una
    // diferencia sin tener que abrir la pantalla. Quien no lo quiera lo oculta
    // (preset «Sin detalle de egresos»).
    { type: "movements" },
    // Con el detalle oculto quedan dos reglas seguidas, y el motor las funde.
    sep("double"),
    { type: "cash_count", label: "EFECTIVO EN EL CAJON" },
    sep("double"),
    { type: "result", size: "large", bold: true, align: "center" },
    sep("double"),
    { type: "orders_list", align: "center" },
    { type: "printed_at", label: "Impreso", align: "center" },
    { type: "signature", label: "Firma", visible: false },
  ],
};

/** Cómo se llama cada documento en el editor. */
export const NOMBRE_DE_DOCUMENTO: Record<DocumentKind, string> = {
  comanda: "Comanda",
  precuenta: "Precuenta",
  comprobante: "Comprobante",
  cierre: "Cierre de caja",
  electronico: "Boleta y factura",
};

/**
 * ¿Este bloque no se puede ocultar EN ESTE documento?
 *
 * `DefinicionBloque.obligatorio` es `true` (en todos) o una lista de documentos,
 * y leerlo a pelo como booleano trata cualquier lista como «siempre»: la fecha
 * es obligatoria en la boleta y opcional en la comanda. Todo el que decida si un
 * bloque se puede ocultar, mover o borrar pasa por aquí.
 */
export function esObligatorio(type: BlockType, kind: DocumentKind): boolean {
  const o = DEFINICIONES[type]?.obligatorio;
  if (o === true) return true;
  return typeof o === "object" && o !== null && o.includes(kind);
}

/** Las opciones de un bloque que aplican en ESTE documento. */
export function opcionesDe(type: BlockType, kind: DocumentKind) {
  return (DEFINICIONES[type].opciones ?? []).filter(
    (o) => !o.solo || o.solo.includes(kind),
  );
}
