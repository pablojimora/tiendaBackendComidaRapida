const { getPool } = require("../database/connection")
const { handleError } = require("../utils/errorHandler")

const getTotalExpression = () =>
  "COALESCE(dt.subtotal, 0) - COALESCE(p.descuento, 0) + COALESCE(p.aumento, 0)"

// Obtener todos los pedidos o uno por ID
const getPedidos = async (req, res) => {
  try {
    const { id } = req.params
    const pool = getPool()
    const connection = await pool.getConnection()

    if (id) {
      // Obtener pedido con información del cliente
      const [pedidos] = await connection.query(
        `SELECT p.*, c.nombre, c.apellido, c.email, ${getTotalExpression()} AS total
        FROM pedido p 
        INNER JOIN clientes c ON p.id_cliente = c.id_cliente 
        LEFT JOIN (
          SELECT id_pedido, SUM(precio * cantidad) AS subtotal
          FROM detalle_pedido
          GROUP BY id_pedido
        ) dt ON dt.id_pedido = p.id
        WHERE p.id = ?`,
        [id],
      )

      if (pedidos.length > 0) {
        const pedido = pedidos[0]

        // Obtener detalles del pedido
        const [detalles] = await connection.query(
          `SELECT dp.*, pr.nombre as producto_nombre 
          FROM detalle_pedido dp 
          INNER JOIN productos pr ON dp.id_producto = pr.id 
          WHERE dp.id_pedido = ?`,
          [id],
        )

        pedido.detalles = detalles
        res.json(pedido)
      } else {
        res.status(404).json({ message: "Pedido no encontrado" })
      }
    } else {
      const [rows] = await connection.query(
        `SELECT p.*, c.nombre, c.apellido, c.email, ${getTotalExpression()} AS total
        FROM pedido p 
        INNER JOIN clientes c ON p.id_cliente = c.id_cliente 
        LEFT JOIN (
          SELECT id_pedido, SUM(precio * cantidad) AS subtotal
          FROM detalle_pedido
          GROUP BY id_pedido
        ) dt ON dt.id_pedido = p.id
        ORDER BY p.id DESC`,
      )
      res.json(rows)
    }

    connection.release()
  } catch (error) {
    handleError(res, error, "Error al obtener pedidos")
  }
}

// Crear pedido
const createPedido = async (req, res) => {
  try {
    const { id_cliente, descuento, metodo_pago, aumento, productos } = req.body

    if (!id_cliente || !metodo_pago || !productos || productos.length === 0) {
      return res.status(400).json({ message: "Cliente, método de pago y productos son requeridos" })
    }

    const pool = getPool()
    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      let subtotal = 0

      // Crear el pedido
      const [pedidoResult] = await connection.query(
        "INSERT INTO pedido (id_cliente, descuento, metodo_pago, aumento) VALUES (?, ?, ?, ?)",
        [id_cliente, descuento || 0, metodo_pago, aumento || 0],
      )
      const pedidoId = pedidoResult.insertId

      // Agregar productos al detalle del pedido
      for (const producto of productos) {
        const precio = Number(producto.precio) || 0
        const cantidad = Number(producto.cantidad) || 0

        await connection.query(
          "INSERT INTO detalle_pedido (id_pedido, id_producto, precio, cantidad) VALUES (?, ?, ?, ?)",
          [pedidoId, producto.id_producto, precio, cantidad],
        )

        subtotal += precio * cantidad

        // Actualizar stock
        await connection.query("UPDATE productos SET stock = stock - ? WHERE id = ?", [
          cantidad,
          producto.id_producto,
        ])
      }

      const total = subtotal - (Number(descuento) || 0) + (Number(aumento) || 0)

      await connection.commit()

      res.status(201).json({
        message: "Pedido creado con éxito",
        id: pedidoId,
        total,
      })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  } catch (error) {
    handleError(res, error, "Error al crear pedido")
  }
}

// Actualizar pedido
const updatePedido = async (req, res) => {
  try {
    const { id } = req.params
    const { id_cliente, descuento, metodo_pago, aumento } = req.body

    const pool = getPool()
    const connection = await pool.getConnection()
    const [result] = await connection.query(
      "UPDATE pedido SET id_cliente = ?, descuento = ?, metodo_pago = ?, aumento = ? WHERE id = ?",
      [id_cliente, descuento, metodo_pago, aumento, id],
    )
    connection.release()

    if (result.affectedRows > 0) {
      res.json({ message: "Pedido actualizado con éxito" })
    } else {
      res.status(404).json({ message: "Pedido no encontrado" })
    }
  } catch (error) {
    handleError(res, error, "Error al actualizar pedido")
  }
}

// Actualizar estado del pedido (PATCH)
const updateEstadoPedido = async (req, res) => {
  try {
    const { id } = req.params
    const { estado } = req.body

    const estadosValidos = ["pendiente", "procesando", "completado", "cancelado"]
    
    if (!estado || !estadosValidos.includes(estado)) {
      return res.status(400).json({ 
        message: "Estado inválido. Debe ser: pendiente, procesando, completado o cancelado" 
      })
    }

    const pool = getPool()
    const connection = await pool.getConnection()
    const [result] = await connection.query(
      "UPDATE pedido SET estado = ? WHERE id = ?",
      [estado, id],
    )
    connection.release()

    if (result.affectedRows > 0) {
      res.json({ message: "Estado del pedido actualizado con éxito", estado })
    } else {
      res.status(404).json({ message: "Pedido no encontrado" })
    }
  } catch (error) {
    handleError(res, error, "Error al actualizar estado del pedido")
  }
}

// Eliminar pedido
const deletePedido = async (req, res) => {
  try {
    const { id } = req.params

    const pool = getPool()
    const connection = await pool.getConnection()
    const [result] = await connection.query("DELETE FROM pedido WHERE id = ?", [id])
    connection.release()

    if (result.affectedRows > 0) {
      res.json({ message: "Pedido eliminado con éxito" })
    } else {
      res.status(404).json({ message: "Pedido no encontrado" })
    }
  } catch (error) {
    handleError(res, error, "Error al eliminar pedido")
  }
}

module.exports = {
  getPedidos,
  createPedido,
  updatePedido,
  updateEstadoPedido,
  deletePedido,
}
