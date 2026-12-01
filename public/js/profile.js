import { renderNavbar, requireAuth, formatDate } from "./ui.js";

const user = requireAuth();
if (user) {
  renderNavbar("profile");
  document.querySelector("#profile-name").textContent = user.name;
  document.querySelector("#profile-email").textContent = user.email;
  document.querySelector("#profile-created").textContent = formatDate(user.createdAt);
}
