// Halaman Dashboard. Terhubung ke: SummaryCards.jsx, ProfitChart.jsx, TransactionTable.jsx, components/MonthPicker/MonthPicker.jsx
import ModelStatus from './ModelStatus';
import SummaryCards from './SummaryCards';
import ProfitChart from './ProfitChart';
import TransactionTable from './TransactionTable';
import MonthPicker from '../../components/MonthPicker/MonthPicker';
import './Dashboard.css';

function Dashboard() {
  return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', padding: '32px', width: '100%', boxSizing: 'border-box' }}>
      <div className="dashboard-header">
        <h1 style={{ fontSize: '32px', fontWeight: 700, margin: 0 }}>Dashboard</h1>
        <MonthPicker />
      </div>
      <SummaryCards />
      <ModelStatus />
      <ProfitChart />
      <TransactionTable />
    </div>
  );
}

export default Dashboard;
