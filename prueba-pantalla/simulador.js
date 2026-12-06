(() => {
  const formatoFecha = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Guatemala'});
  const fecha = formatoFecha.format(new Date());
  const hora = () => new Date().toLocaleTimeString('es-GT', {
    timeZone: 'America/Guatemala', hour12: false
  });
  const ventas = [];
  const deudas = [];
  let cerrado = false;

  function registrarVenta(metodo, monto, observacion, id) {
    if (cerrado) throw new Error('El día está cerrado.');
    const anterior = ventas.find(venta => venta.id === id);
    if (anterior) return anterior;
    const venta = {
      id, hora: hora(), metodo, observacion, estado: 'ACTIVA',
      monto: metodo === 'GASTO' ? -Math.abs(monto) : monto
    };
    ventas.unshift(venta);
    return venta;
  }

  const operaciones = {
    obtenerEstadoCaja: () => ({
      fecha, fechaBonita: fecha.split('-').reverse().join('/'), cerrado, ventas
    }),
    listarDeudasPublico: () => deudas,
    registrarVenta,
    registrarDeuda(cliente, monto, fechaDeuda, telefono) {
      deudas.unshift({
        id: crypto.randomUUID(), cliente, fechaDeuda, telefono,
        montoOriginal: monto, totalAbonado: 0, saldo: monto, estado: 'PENDIENTE'
      });
      return {ok: true};
    },
    registrarAbonoDeuda(id, monto, metodo) {
      const deuda = deudas.find(item => item.id === id);
      if (!deuda || monto <= 0 || monto > deuda.saldo) {
        throw new Error('El abono supera el saldo de la deuda.');
      }
      registrarVenta(metodo, monto, 'ABONO DE PRUEBA', crypto.randomUUID());
      deuda.totalAbonado = Math.round((deuda.totalAbonado + monto) * 100) / 100;
      deuda.saldo = Math.round((deuda.saldo - monto) * 100) / 100;
      deuda.estado = deuda.saldo === 0 ? 'PAGADA' : 'PENDIENTE';
      deuda.ultimoAbono = fecha;
      return {ok: true, monto};
    },
    cerrarDiaGeneral() {
      cerrado = true;
      return {ok: true};
    }
  };

  function crearCliente(exito, fallo) {
    return {
      withSuccessHandler: callback => crearCliente(callback, fallo),
      withFailureHandler: callback => crearCliente(exito, callback),
      ...Object.fromEntries(Object.entries(operaciones).map(([nombre, operar]) => [
        nombre,
        (...args) => {
          Promise.resolve()
            .then(() => structuredClone(operar(...args)))
            .then(exito, fallo);
        }
      ]))
    };
  }

  window.google = {script: {run: crearCliente()}};
})();
