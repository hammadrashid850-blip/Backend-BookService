const express = require("express");
const router = express.Router();
const c = require("../controllers/productController");
const checkProductLimit = require("../middleware/productLimit");

router.get("/user/me", c.getCurrentUser);
router.post("/product/add", checkProductLimit, c.addProduct);
router.get("/products", c.getAllProducts);
router.put("/product/update/:id", c.updateProduct);
router.delete("/product/delete/:id", c.deleteProduct);

// ===== SHOP WALE ROUTES - Pehle rakhe hain taake /product/:id se takrayen nahi =====
router.get("/shop/my-products", c.getShopProducts);
router.get("/shop/dashboard", c.getShopDashboard);
router.post("/shop/rate", c.rateShop);
router.get("/shop/top-rated", c.getTopRatedShops);

// ===== ADMIN STAR WALE =====
router.post("/admin-give-star", c.giveAdminStar);
router.get("/admin-stars/:phone", c.getAdminStars);

// ===== SAB SE AAKHIR ME - /:id wala hamesha aakhir me rakho =====
router.get("/product/:id", c.getProductById);

module.exports = router;