const express = require("express");
const router = express.Router();
const c = require("../controllers/productController");
const checkProductLimit = require("../middleware/productLimit");

// ===== USER =====
router.get("/user/me", c.getCurrentUser);

// ===== PRODUCT ADD / LIST =====
router.post("/product/add", checkProductLimit, c.addProduct);
router.get("/products", c.getAllProducts);
router.put("/product/update/:id", c.updateProduct);
router.delete("/product/delete/:id", c.deleteProduct);

// ===== NEW - PRODUCT LIKE / DIL WALA BUTTON =====
router.post("/product/like/:id", c.toggleProductLike);

// ===== NEW - PRODUCT VIEW / AANKH WALA =====
router.post("/product/view/:id", c.addProductView);

// ===== SHOP WALE ROUTES - HAMESHA /product/:id SE PEHLE RAKHO =====
// Agar ye neeche honge to Express /shop/my-products ko /product/:id samajh lega
// aur Shop ko product nahi milenge, phir dobara getAllProducts chalega aur slow hoga
router.get("/shop/my-products", c.getShopProducts);
router.get("/shop/dashboard", c.getShopDashboard);
router.post("/shop/rate", c.rateShop);
router.get("/shop/top-rated", c.getTopRatedShops);

// ===== ADMIN STAR WALE - 3 STAR WALA LOGIC =====
router.post("/admin-give-star", c.giveAdminStar);
router.get("/admin-stars/:phone", c.getAdminStars);

// ===== SAB SE AAKHIR ME - /:id wala hamesha aakhir me =====
// Ye sab se neeche is liye hai taake upar wale kisi route se takraye nahi
router.get("/product/:id", c.getProductById);

module.exports = router;