const express = require("express");
const router = express.Router();
const c = require("../controllers/productController");
const checkProductLimit = require("../middleware/productLimit"); 

router.get("/user/me", c.getCurrentUser);
router.post("/product/add", checkProductLimit, c.addProduct); 
router.get("/products", c.getAllProducts);
router.put("/product/update/:id", c.updateProduct);
router.delete("/product/delete/:id", c.deleteProduct);
router.get("/shop/my-products", c.getShopProducts);
router.get("/shop/dashboard", c.getShopDashboard);
router.post("/shop/rate", c.rateShop);
router.get("/shop/top-rated", c.getTopRatedShops);
router.get("/product/:id", c.getProductById);

// 👇 NAYA - 3 STAR WALA ADMIN LOGIC - 2 Routes Add Ki Hain
// Admin Panel: Click -> Alert -> OK -> Ye Route Star Save karegi
router.post("/admin-give-star", c.giveAdminStar);
// App: Shop ke Profile me Admin wale 3 Star dikhane ke liye
router.get("/admin-stars/:phone", c.getAdminStars);

module.exports = router;