// После публикации Worker укажи его адрес ниже.
const API_BASE = "https://YOUR-WORKER.workers.dev";
let lastId = "";
let hideTimer;
const box = document.getElementById("alert");
async function checkDonation() {
  if (API_BASE.includes("YOUR-WORKER")) return;
  try {
    const response = await fetch(API_BASE + "/api/latest-alert", { cache: "no-store" });
    if (!response.ok) return;
    const event = await response.json();
    if (!event || !event.id || event.id === lastId) return;
    lastId = event.id;
    document.getElementById("name").textContent = event.nickname || "Аноним";
    document.getElementById("amount").textContent = "⭐ " + event.amount + " Stars";
    document.getElementById("message").textContent = event.message || "";
    box.classList.add("show");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => box.classList.remove("show"), 9000);
  } catch (error) {}
}
checkDonation();
setInterval(checkDonation, 2000);
