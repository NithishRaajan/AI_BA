import streamlit as st
import pandas as pd

# Set up page configuration
st.set_page_config(page_title="AI Business Intelligence Copilot", layout="wide")

st.title("📊 AI Business Intelligence Copilot")
st.subheader("Phase 1: Smart Data Ingestion & Automated Cleaning")

# 1. File Upload Section
uploaded_file = st.file_uploader("Upload your enterprise data (CSV or Excel)", type=["csv", "xlsx"])

def clean_data(df):
    """Automated Data Cleaning Pipeline"""
    # Remove complete duplicate rows
    df = df.drop_duplicates()
    
    # Standardize column names (lowercase, replace spaces/special chars with underscores)
    df.columns = df.columns.str.strip().str.lower().str.replace(' ', '_').str.replace('-', '_')
    
    # Handle missing values
    for col in df.columns:
        if df[col].dtype in ['int64', 'float64']:
            # Fill numerical missing values with the median
            df[col] = df[col].fillna(df[col].median())
        else:
            # Fill categorical missing values with 'Unknown'
            df[col] = df[col].fillna('Unknown')
            
    return df

if uploaded_file is not None:
    # Read the file based on its extension
    try:
        if uploaded_file.name.endswith('.csv'):
            raw_df = pd.read_csv(uploaded_file)
        else:
            raw_df = pd.read_excel(uploaded_file)
            
        # Create two tabs for comparison
        tab1, tab2 = st.tabs(["Raw Data Preview", "Cleaned & Standardized Data"])
        
        with tab1:
            st.warning(f"📋 Detected {raw_df.shape[0]} rows and {raw_df.shape[1]} columns.")
            st.dataframe(raw_df.head(10))
            
        with tab2:
            # Process through our automated pipeline
            cleaned_df = clean_data(raw_df.copy())
            st.success("✨ Automated cleaning complete: Duplicates removed, columns standardized, and missing values handled!")
            st.dataframe(cleaned_df.head(10))
            
            # Save the cleaned dataframe into Streamlit's session state to use in later steps
            st.session_state['data'] = cleaned_df
            
    except Exception as e:
        st.error(f"Error loading file: {e}")
else:
    st.info("💡 Please upload a CSV or Excel file to begin.")