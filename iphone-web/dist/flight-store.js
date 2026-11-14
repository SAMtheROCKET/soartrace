"use strict";

const webFlightStore = (() => {
  const DATABASE_NAME = "soartrace-iphone-web-v1";
  const STORE_NAME = "flights";
  let databasePromise = null;

  /**
   * Open the existing IndexedDB flight store once per page load.
   * @returns {Promise<IDBDatabase>} Open database connection.
   * @warning The schema version must stay compatible with stored flights.
   */
  function openDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      const openRequest = indexedDB.open(DATABASE_NAME, 1);
      openRequest.onupgradeneeded = () => {
        openRequest.result.createObjectStore(STORE_NAME, {
          keyPath: "id",
        });
      };
      openRequest.onsuccess = () => resolve(openRequest.result);
      openRequest.onerror = () => reject(openRequest.error);
    });
    return databasePromise;
  }

  /**
   * Run one transaction and return its request result after commit.
   * @param {IDBTransactionMode} mode - Read-only or read-write mode.
   * @param {(store:IDBObjectStore)=>IDBRequest} action - Store operation.
   * @returns {Promise<unknown>} Result from the committed request.
   * @warning A failed transaction rejects without changing saved flights.
   */
  async function dbAction(mode, action) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const store = transaction.objectStore(STORE_NAME);
      const request = action(store);
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  /**
   * Save or replace one flight on this device.
   * @param {object} flight - Flight with a stable id.
   * @returns {Promise<void>} Resolves after the transaction commits.
   * @warning This local copy can be lost if the web app is removed.
   */
  async function putFlight(flight) {
    await dbAction("readwrite", (store) => store.put(flight));
  }

  /**
   * Remove one local flight by its identifier.
   * @param {string} flightId - Stable flight identifier.
   * @returns {Promise<void>} Resolves after the transaction commits.
   * @warning Cloud copies require a separate delete operation.
   */
  async function removeFlight(flightId) {
    await dbAction("readwrite", (store) => store.delete(flightId));
  }

  return { dbAction, putFlight, removeFlight };
})();
