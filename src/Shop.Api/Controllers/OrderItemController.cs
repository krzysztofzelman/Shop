using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;

[ApiController]
[Route("api/[controller]")]
public class OrderItemController : ControllerBase
{
    private readonly IConfiguration _config;

    public OrderItemController(IConfiguration config)
    {
        _config = config;
    }

    [HttpGet("{orderId}")]
    public IActionResult GetOrdersItems(int orderId)
    {
        if (orderId <= 0)
        {
            return BadRequest("Order id must be greater than zero.");
        }

        List<OrderItemDetails> items = new List<OrderItemDetails>();
        string connectionString = _config.GetConnectionString("ShopDb") ?? "";

        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "SELECT oi.Id, oi.OrderId, oi.ProductId, p.Name AS ProductName, oi.Quantity, oi.Price FROM OrderItems oi LEFT JOIN Products p ON p.Id = oi.ProductId WHERE oi.OrderId = @OrderId ORDER BY oi.Id";
            command.Parameters.AddWithValue("@OrderId", orderId);
            SqliteDataReader reader = command.ExecuteReader();
            while (reader.Read())
            {
                items.Add(new OrderItemDetails
                {
                    Id = Convert.ToInt32(reader["Id"]),
                    OrderId = Convert.ToInt32(reader["OrderId"]),
                    ProductId = Convert.ToInt32(reader["ProductId"]),
                    ProductName = reader["ProductName"] == DBNull.Value ? null : Convert.ToString(reader["ProductName"]),
                    Quantity = Convert.ToInt32(reader["Quantity"]),
                    Price = Convert.ToDecimal(reader["Price"])
                });
            }
        }
        return Ok(items);
    }

    [HttpPost]
    public IActionResult AddOrderItem(OrderItem? newItem)
    {
        if (newItem is null)
        {
            return BadRequest("Order item is required.");
        }
        if (newItem.OrderId <= 0)
        {
            return BadRequest("Order id must be greater than zero.");
        }
        if (newItem.ProductId <= 0)
        {
            return BadRequest("Product id must be greater than zero.");
        }
        if (newItem.Quantity <= 0)
        {
            return BadRequest("Quantity must be greater than zero.");
        }

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            using SqliteTransaction transaction = connection.BeginTransaction();

            SqliteCommand orderCommand = connection.CreateCommand();
            orderCommand.Transaction = transaction;
            orderCommand.CommandText = "SELECT COUNT(*) FROM Orders WHERE Id = @OrderId";
            orderCommand.Parameters.AddWithValue("@OrderId", newItem.OrderId);
            if (Convert.ToInt32(orderCommand.ExecuteScalar()) == 0)
            {
                return BadRequest("Order does not exist.");
            }

            SqliteCommand productCommand = connection.CreateCommand();
            productCommand.Transaction = transaction;
            productCommand.CommandText = "SELECT Price FROM Products WHERE Id = @ProductId";
            productCommand.Parameters.AddWithValue("@ProductId", newItem.ProductId);
            object? productPrice = productCommand.ExecuteScalar();
            if (productPrice is null || productPrice == DBNull.Value)
            {
                return BadRequest("Product does not exist.");
            }

            SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = "INSERT INTO OrderItems (OrderId, ProductId, Quantity, Price) VALUES (@OrderId, @ProductId, @Quantity, @Price)";
            command.Parameters.AddWithValue("@OrderId", newItem.OrderId);
            command.Parameters.AddWithValue("@ProductId", newItem.ProductId);
            command.Parameters.AddWithValue("@Quantity", newItem.Quantity);
            command.Parameters.AddWithValue("@Price", Convert.ToDecimal(productPrice));
            command.ExecuteNonQuery();
            transaction.Commit();
        }
        return Ok();
    }
}
