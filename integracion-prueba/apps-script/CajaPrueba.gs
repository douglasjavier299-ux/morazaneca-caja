// Backend de prueba. Configurar con el ID de una hoja creada para esta prueba.
const CAJA_TEST_PROPERTY = 'CAJA_TEST_SPREADSHEET_ID';
const CAJA_TEST_MARKER = 'Caja - prueba GitHub';

function hojaCajaPrueba_() {
  const id = PropertiesService.getScriptProperties().getProperty(CAJA_TEST_PROPERTY);
  if (!id) throw new Error('Falta configurar la hoja de prueba.');
  const libro = SpreadsheetApp.openById(id);
  if (libro.getName() !== CAJA_TEST_MARKER) {
    throw new Error('Este despliegue solo usa la hoja Caja - prueba GitHub.');
  }
  return libro;
}

function ejecutarCaja(nombre, argumentos) {
  if (!Array.isArray(argumentos)) throw new Error('Parámetros inválidos.');
  const operaciones = new Map([
    ['obtenerEstadoCaja', [obtenerEstadoCaja_, 0]],
    ['registrarVenta', [registrarVenta_, 4]],
    ['registrarDeuda', [registrarDeuda_, 4]],
    ['listarDeudasPublico', [listarDeudasPublico_, 0]],
    ['registrarAbonoDeuda', [registrarAbonoDeuda_, 3]],
    ['cerrarDiaGeneral', [cerrarDiaGeneral_, 0]]
  ]);
  const operacion = operaciones.get(nombre);
  if (!operacion || argumentos.length !== operacion[1]) {
    throw new Error('Operación de Caja no permitida.');
  }
  return operacion[0](...argumentos);
}

function textoHojaCaja_(valor) {
  return /^[=+@-]/.test(valor) ? "'" + valor : valor;
}

const TZ = 'America/Guatemala';

const SHEETS = {

  VENTAS: 'Ventas',

  CIERRES: 'Cierres',

  DEUDAS: 'Deudas',

  ABONOS: 'Abonos_Deudas'

};

function obtenerEstadoCaja_() {
  const now = new Date();
  const fecha = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  return {
    fecha,
    fechaBonita: Utilities.formatDate(now, TZ, 'dd/MM/yyyy'),
    ventas: listarVentasPublicoPorFecha_(fecha),
    cerrado: cierreExiste_(fecha)
  };
}

function registrarVenta_(metodo, monto, observacion, clientSaleId) {
  metodo = String(metodo || '').toUpperCase();
  observacion = String(observacion || '').trim();
  if (metodo === 'GASTO') observacion = observacion.toLocaleUpperCase('es-GT');
  if (!['EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'GASTO'].includes(metodo)) {
    throw new Error('Tipo de movimiento inválido.');
  }
  monto = Number(monto);
  if (!isFinite(monto) || monto <= 0) {
    throw new Error('Monto inválido.');
  }
  if (metodo === 'GASTO' && !observacion) {
    throw new Error('La observación es obligatoria para registrar un gasto.');
  }
  const now = new Date();
  const fecha = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  if (cierreExiste_(fecha)) {
    throw new Error('El día ya fue cerrado. No se pueden registrar más movimientos hoy.');
  }
  monto = Math.round(monto * 100) / 100;
  if (metodo === 'GASTO') {
    monto = -Math.abs(monto);
  }
  const fechaHora = Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm:ss');
  const hora = Utilities.formatDate(now, TZ, 'HH:mm:ss');
  const id =
    (metodo === 'GASTO' ? 'G-' : 'V-') +
    Utilities.formatDate(now, TZ, 'yyyyMMdd-HHmmss') +
    '-' +
    Utilities.getUuid().slice(0,5).toUpperCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    hojaCajaPrueba_()
      .getSheetByName(SHEETS.VENTAS)
      .appendRow([
        id,
        fecha,
        fechaHora,
        hora,
        metodo,
        monto,
        'ACTIVA',
        textoHojaCaja_(observacion),
        '',
        ''
      ]);
  } finally {
    lock.releaseLock();
  }
  return {
    ok: true,
    clientSaleId: clientSaleId || '',
    id,
    fecha,
    hora,
    metodo,
    monto,
    observacion,
    estado: 'ACTIVA'
  };
}

function registrarDeuda_(cliente, monto, fechaDeuda, telefono) {
  cliente = String(cliente || '').trim().toLocaleUpperCase('es-GT');
  telefono = String(telefono || '').trim();
  fechaDeuda = normalizarFecha_(fechaDeuda);
  monto = redondear_(Number(monto));
  if (!cliente) throw new Error('El nombre del cliente es obligatorio.');
  if (!isFinite(monto) || monto <= 0) throw new Error('Monto de deuda inválido.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaDeuda)) throw new Error('Fecha de deuda inválida.');
  const now = new Date();
  const id = 'D-' + Utilities.formatDate(now, TZ, 'yyyyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0,5).toUpperCase();
  const fechaHora = Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm:ss');
  hojaCajaPrueba_().getSheetByName(SHEETS.DEUDAS).appendRow([
    id, fechaDeuda, fechaHora, textoHojaCaja_(cliente), textoHojaCaja_(telefono), monto, 0, monto, 'PENDIENTE', ''
  ]);
  return {ok:true, id:id};
}

function listarDeudasPublico_() {
  const sh = hojaCajaPrueba_().getSheetByName(SHEETS.DEUDAS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2,1,sh.getLastRow()-1,10).getValues()
    .map(r => ({
      id:String(r[0]),
      fechaDeuda:normalizarFecha_(r[1]),
      fechaHoraRegistro:normalizarFechaHora_(r[2]),
      cliente:String(r[3] || ''),
      telefono:String(r[4] || ''),
      montoOriginal:redondear_(r[5]),
      totalAbonado:redondear_(r[6]),
      saldo:redondear_(r[7]),
      estado:String(r[8] || 'PENDIENTE'),
      ultimoAbono:r[9] ? normalizarFecha_(r[9]) : ''
    }))
    .sort((a,b) => {
      if (a.estado !== b.estado) return a.estado === 'PENDIENTE' ? -1 : 1;
      return b.fechaHoraRegistro.localeCompare(a.fechaHoraRegistro);
    });
}

function registrarAbonoDeuda_(idDeuda, monto, metodo) {
  idDeuda = String(idDeuda || '').trim();
  metodo = String(metodo || '').toUpperCase();
  monto = redondear_(Number(monto));
  if (!idDeuda) throw new Error('Deuda inválida.');
  if (!['EFECTIVO','TARJETA','TRANSFERENCIA'].includes(metodo)) throw new Error('Método de pago inválido.');
  if (!isFinite(monto) || monto <= 0) throw new Error('Monto de abono inválido.');
  const now = new Date();
  const fecha = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  if (cierreExiste_(fecha)) throw new Error('El día ya fue cerrado. No se puede registrar el abono como venta hoy.');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const ss = hojaCajaPrueba_();
    const sh = ss.getSheetByName(SHEETS.DEUDAS);
    if (!sh || sh.getLastRow() < 2) throw new Error('Deuda no encontrada.');
    const rows = sh.getRange(2,1,sh.getLastRow()-1,10).getValues();
    let idx = -1;
    for (let i=0; i<rows.length; i++) {
      if (String(rows[i][0]) === idDeuda) { idx = i; break; }
    }
    if (idx < 0) throw new Error('Deuda no encontrada.');
    const row = rows[idx];
    const cliente = String(row[3] || '');
    const saldoActual = redondear_(Number(row[7]));
    const totalAbonadoActual = redondear_(Number(row[6]));
    const estado = String(row[8] || 'PENDIENTE');
    if (estado === 'PAGADA' || saldoActual <= 0) throw new Error('Esta deuda ya está pagada.');
    if (monto > saldoActual) throw new Error('El abono no puede ser mayor al saldo pendiente de ' + saldoActual.toFixed(2) + '.');
    const fechaHora = Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm:ss');
    const hora = Utilities.formatDate(now, TZ, 'HH:mm:ss');
    const idVenta = 'V-' + Utilities.formatDate(now, TZ, 'yyyyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0,5).toUpperCase();
    const idAbono = 'A-' + Utilities.formatDate(now, TZ, 'yyyyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0,5).toUpperCase();
    const observacion = 'ABONO DEUDA ' + idDeuda + ' · ' + cliente;
    ss.getSheetByName(SHEETS.VENTAS).appendRow([
      idVenta, fecha, fechaHora, hora, metodo, monto, 'ACTIVA', observacion, '', ''
    ]);
    const nuevoAbonado = redondear_(totalAbonadoActual + monto);
    const nuevoSaldo = redondear_(saldoActual - monto);
    const nuevoEstado = nuevoSaldo <= 0 ? 'PAGADA' : 'PENDIENTE';
    sh.getRange(idx + 2, 7, 1, 4).setValues([[nuevoAbonado, nuevoSaldo, nuevoEstado, fecha]]);
    ss.getSheetByName(SHEETS.ABONOS).appendRow([
      idAbono, idDeuda, fecha, fechaHora, monto, metodo, idVenta
    ]);
    return {ok:true, idDeuda:idDeuda, idVenta:idVenta, idAbono:idAbono, monto:monto, saldo:nuevoSaldo, estado:nuevoEstado};
  } finally {
    lock.releaseLock();
  }
}

function cerrarDiaGeneral_() {
  const fecha = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  if (cierreExiste_(fecha)) {
    throw new Error('El día ya fue cerrado.');
  }
  const resumen = resumirFecha_(fecha);
  hojaCajaPrueba_()
    .getSheetByName(SHEETS.CIERRES)
    .appendRow([
      fecha,
      Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'),
      'CAJA',
      resumen.efectivo,
      resumen.tarjeta,
      resumen.transferencia,
      resumen.total,
      '',
      '',
      'Cierre realizado desde caja'
    ]);
  return {
    ok: true,
    fecha
  };
}

function listarVentasPublicoPorFecha_(fecha) {
  return ventasFecha_(fecha)
    .sort((a, b) => (a.fechaHora < b.fechaHora ? 1 : -1))
    .map(v => ({
      id: v.id,
      fecha: v.fecha,
      hora: v.hora,
      metodo: v.metodo,
      monto: v.monto,
      observacion: v.observacion,
      estado: v.estado
    }));
}

function resumirFecha_(fecha) {
  const movimientos = ventasFecha_(fecha).filter(v => v.estado === 'ACTIVA');
  const resumen = {
    fecha,
    efectivo: 0,
    tarjeta: 0,
    transferencia: 0,
    gastos: 0,
    ventasBrutas: 0,
    total: 0,
    cantidad: movimientos.length
  };
  movimientos.forEach(v => {
    if (v.metodo === 'EFECTIVO') {
      resumen.efectivo += v.monto;
      resumen.ventasBrutas += v.monto;
    }
    if (v.metodo === 'TARJETA') {
      resumen.tarjeta += v.monto;
      resumen.ventasBrutas += v.monto;
    }
    if (v.metodo === 'TRANSFERENCIA') {
      resumen.transferencia += v.monto;
      resumen.ventasBrutas += v.monto;
    }
    if (v.metodo === 'GASTO') {
      resumen.gastos += Math.abs(v.monto);
    }
    resumen.total += v.monto;
  });
  ['efectivo','tarjeta','transferencia','gastos','ventasBrutas','total'].forEach(k => {
    resumen[k] = Math.round(resumen[k] * 100) / 100;
  });
  return resumen;
}

function ventasFecha_(fecha) {
  const sh = hojaCajaPrueba_().getSheetByName(SHEETS.VENTAS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh
    .getRange(2, 1, sh.getLastRow() - 1, 10)
    .getValues()
    .filter(r => normalizarFecha_(r[1]) === String(fecha))
    .map(r => ({
      id: String(r[0]),
      fecha: normalizarFecha_(r[1]),
      fechaHora: normalizarFechaHora_(r[2]),
      hora: normalizarHora_(r[3]),
      metodo: String(r[4]),
      monto: Number(r[5]) || 0,
      estado: String(r[6]),
      observacion: String(r[7] || ''),
      anuladaPor: String(r[8] || ''),
      fechaAnulacion: r[9] ? normalizarFechaHora_(r[9]) : ''
    }));
}

function cierreExiste_(fecha) {
  const sh = hojaCajaPrueba_().getSheetByName(SHEETS.CIERRES);
  if (!sh || sh.getLastRow() < 2) return false;
  return sh
    .getRange(2, 1, sh.getLastRow() - 1, 1)
    .getValues()
    .flat()
    .some(v => normalizarFecha_(v) === String(fecha));
}

function redondear_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizarFecha_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, TZ, 'yyyy-MM-dd');
  }
  const text = String(value || '').trim();
  // Ya viene como yyyy-MM-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }
  // Caso común mostrado por Sheets: dd/MM/yyyy
  const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    return [
      m[3],
      String(m[2]).padStart(2, '0'),
      String(m[1]).padStart(2, '0')
    ].join('-');
  }
  return text;
}

function normalizarFechaHora_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, TZ, 'yyyy-MM-dd HH:mm:ss');
  }
  return String(value || '');
}

function normalizarHora_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, TZ, 'HH:mm:ss');
  }
  return String(value || '');
}
