/**
 * Convierte el error técnico de una impresora en qué pasó y qué hacer.
 *
 * Quien lo lee está en la caja con clientes delante: «ECONNREFUSED» no le dice
 * nada, «Revisa que esté encendida» sí. El texto original no se pierde: la
 * ventana lo enseña aparte, para soporte.
 */
export interface Explicacion {
  titulo: string
  queHacer: string
}

const REGLAS: Array<[RegExp, Explicacion]> = [
  [
    /(sin papel|tapa abierta|con un error) a mitad del ticket/i,
    {
      titulo: 'La impresora se detuvo a mitad del ticket',
      queHacer: 'Pon papel, cierra la tapa y mira si el ticket salió completo.',
    },
  ],
  [/sin papel/i, { titulo: 'La impresora no tiene papel', queHacer: 'Pon un rollo nuevo y cierra la tapa.' }],
  [/tapa abierta/i, { titulo: 'La impresora tiene la tapa abierta', queHacer: 'Ciérrala hasta que haga clic.' }],
  [
    /en pausa o con un error/i,
    {
      titulo: 'La impresora está en pausa o con un error',
      queHacer: 'Mira si tiene una luz roja. Si no se quita, apágala y vuelve a encenderla.',
    },
  ],
  [
    /codigo 1801|no coincide con ninguna impresora/i,
    {
      titulo: 'Windows no encuentra esa impresora',
      queHacer: 'Elígela de nuevo en Configuración: puede que le hayan cambiado el nombre.',
    },
  ],
  [
    /apagada o desconectada/i,
    {
      titulo: 'La impresora está apagada o desconectada',
      queHacer: 'Enciéndela y revisa el cable USB.',
    },
  ],
  [
    /access denied|acceso denegado|codigo 5\)/i,
    {
      titulo: 'Otro programa está usando la impresora',
      queHacer: 'Cierra los demás programas que impriman y vuelve a probar.',
    },
  ],
  [
    /no se pudo abrir el puerto/i,
    {
      titulo: 'No encontramos la impresora en ese puerto',
      queHacer: 'Revisa el cable USB y que el puerto COM sea el correcto.',
    },
  ],
  [
    /ENOTFOUND|EAI_AGAIN|PRINTER_HOST es requerido/i,
    {
      titulo: 'La dirección de la impresora no es correcta',
      queHacer: 'Revísala en Configuración. Suele verse como 192.168.1.100.',
    },
  ],
  [
    /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EHOSTDOWN|agotado conectando/i,
    {
      titulo: 'La impresora no responde en la red',
      queHacer: 'Revisa que esté encendida y en la misma red que esta PC.',
    },
  ],
  [
    /PRINTER_NAME es requerido|SERIAL_PATH es requerido/i,
    { titulo: 'Falta elegir la impresora', queHacer: 'Elígela en Configuración.' },
  ],
  [
    /se apagó mientras/i,
    { titulo: 'La PC se apagó mientras imprimía', queHacer: 'Mira si el papel llegó a salir.' },
  ],
  [
    /a mitad del ticket|EPIPE|ECONNRESET|WritePrinter|una parte del ticket|Tiempo de espera agotado/i,
    {
      titulo: 'La impresora se detuvo a mitad del ticket',
      queHacer: 'Revisa el papel y que no esté atascada.',
    },
  ],
  [
    /Tipo de ticket desconocido/i,
    {
      titulo: 'Esta versión no sabe imprimir ese documento',
      queHacer: 'Actualiza el agente e imprímelo otra vez desde Mando.',
    },
  ],
  [
    /serie y correlativo|sin datos fiscales/i,
    {
      titulo: 'El comprobante todavía no tiene número',
      queHacer: 'Espera a que se emita e imprímelo otra vez desde Mando.',
    },
  ],
]

export function explicarFallo(error: string | undefined): Explicacion {
  for (const [patron, explicacion] of REGLAS) {
    if (error && patron.test(error)) return explicacion
  }
  return {
    titulo: 'La impresora no pudo imprimir',
    queHacer: 'Revisa que esté encendida, con papel y conectada.',
  }
}
